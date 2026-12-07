---
title: gRPC
description: gRPC의 동작 방식, HTTP/2와 Protocol Buffers, 로드 밸런싱과 deadline 같은 서비스 간 통신 운영 포인트를 살펴봅니다.
parent: 클라우드와 인프라
nav_order: 17
---

# gRPC

## 목차

- [gRPC란](#grpc란)
- [gRPC의 핵심 구성 요소](#grpc의-핵심-구성-요소)
- [RPC 호출 방식](#rpc-호출-방식)
- [gRPC가 빠른 이유](#grpc가-빠른-이유)
- [REST와의 차이](#rest와의-차이)
- [로드 밸런싱: 왜 한 Pod에 몰리는가](#로드-밸런싱-왜-한-pod에-몰리는가)
- [Deadline과 상태 코드](#deadline과-상태-코드)
- [gRPC 사용 시 주의점](#grpc-사용-시-주의점)
- [적합한 사용 사례](#적합한-사용-사례)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## gRPC란

**gRPC** 는 Google이 시작한 고성능 RPC 프레임워크로, 여러 환경과 언어에서 서비스 간 호출을 효율적으로 만들기 위한 기술입니다.[^grpc-home] 이름의 'g'를 "Google"로 풀어 설명하는 경우가 많지만 공식 정의는 아닙니다. 공식 저장소는 'g'의 의미가 릴리스마다 다르다고 밝히며, 1.0에서는 "gRPC" 자신을 가리키는 재귀 약어였습니다.[^grpc-g]  
gRPC는 "HTTP API를 설계한다"보다 **원격 함수를 정의하고 호출한다**는 모델에 가깝습니다.

이 문서는 **RPC 계약과 전송 모델, 그리고 운영에서 부딪히는 문제**에 집중합니다. REST와 gRPC 중 무엇을 고를지 같은 API 설계 판단은 [API 설계 (API Design)](../system-design/api-design.md), JSON, Protocol Buffers, Avro 같은 포맷 자체의 선택과 호환성 문제는 [직렬화 (Serialization)](../programming/serialization.md) 문서가 더 직접적인 심화 자료입니다.

예를 들어 REST에서는 `/users/123` 같은 리소스 중심으로 접근하지만, gRPC에서는 `GetUser`, `CreateOrder` 같은 RPC 메서드를 정의해 호출합니다.

---

## gRPC의 핵심 구성 요소

- **Protocol Buffers:** 서비스와 메시지 스키마를 `.proto` 파일로 정의합니다.[^grpc-intro]
- **Code Generation:** `protoc`와 gRPC 플러그인으로 클라이언트/서버 코드를 생성합니다.[^grpc-intro]
- **HTTP/2 Transport:** 멀티플렉싱, 스트리밍, 헤더 압축 같은 기능을 활용합니다.[^grpc-home]
- **Channel / Credentials:** 연결 단위 설정과 인증 정보를 붙이는 기본 모델입니다.[^grpc-auth]

```protobuf
syntax = "proto3";

service OrderService {
  rpc GetOrder (GetOrderRequest) returns (Order);           // Unary
  rpc WatchOrders (GetOrderRequest) returns (stream Order);  // Server streaming
}

message GetOrderRequest { string order_id = 1; }
message Order {
  string order_id = 1;   // 필드 번호가 wire format의 식별자이므로 바꾸면 안 됨
  int64 amount = 2;
}
```

이 파일 하나로 서버 인터페이스와 각 언어의 클라이언트 stub이 생성됩니다. gRPC를 설명할 때 중요한 포인트는, **직렬화 포맷과 인터페이스 정의가 코드 생성까지 연결되는 체계**라는 점입니다.

---

## RPC 호출 방식

gRPC는 네 가지 호출 방식을 지원합니다.[^grpc-intro]

| **방식** | **설명** | **적합한 경우** |
| --- | --- | --- |
| Unary | 요청 1개, 응답 1개 | 일반적인 서비스 호출 |
| Server Streaming | 요청 1개, 응답 여러 개 | 대량 조회, 피드 스트리밍 |
| Client Streaming | 요청 여러 개, 응답 1개 | 로그 업로드, 센서 데이터 전송 |
| Bidirectional Streaming | 요청/응답 모두 스트리밍 | 채팅, 실시간 협업 |

REST와 비교했을 때 gRPC가 자주 거론되는 이유도 이 스트리밍 모델 때문입니다. 특히 서비스 간 장시간 연결이나 양방향 데이터 흐름에서는 gRPC가 더 자연스럽습니다.

---

## gRPC가 빠른 이유

gRPC가 일반적으로 빠르다고 말하는 이유는 다음 두 가지가 결합되기 때문입니다.

- **바이너리 직렬화:** Protocol Buffers는 JSON보다 더 작고 파싱 비용이 낮은 경우가 많습니다.[^grpc-intro]
- **HTTP/2 기반 전송:** 하나의 연결에서 여러 요청을 동시에 처리하고 스트리밍을 효율적으로 다룰 수 있습니다.[^grpc-home]

다만 "항상 REST보다 빠르다"처럼 절대적으로 표현하기보다는, 워크로드와 운영 환경에 따라 달라진다고 설명합니다.

- 작은 요청/응답 위주의 단순 공개 API는 REST가 충분히 낫고,
- 성능 차이보다 조직의 운영 편의성과 디버깅 경험이 더 중요할 때도 많습니다.

Protocol Buffers의 기본값, presence, schema evolution 같은 세부 포맷 이슈는 [직렬화 (Serialization)](../programming/serialization.md) 문서에서 이어집니다.

---

## REST와의 차이

| **항목** | **gRPC** | **REST** |
| --- | --- | --- |
| 인터페이스 모델 | RPC 메서드 중심 | 리소스 중심 |
| 데이터 포맷 | 보통 Protocol Buffers | 보통 JSON |
| 전송 | HTTP/2 기반이 일반적 | HTTP/1.1, HTTP/2 모두 가능 |
| 스트리밍 | 기본 지원 | 별도 설계 필요 |
| 브라우저 친화성 | 제한적 | 매우 좋음 |
| 내부 서비스 통신 | 강함 | 많이 사용되지만 비효율적일 수 있음 |

실무에서 자주 나오는 구분은 이렇습니다.

- **외부 공개 API:** REST가 더 단순하고 디버깅/문서화가 쉽습니다.
- **내부 서비스 간 통신:** gRPC가 타입 안정성과 성능 면에서 유리할 수 있습니다.

즉, 둘은 경쟁 기술이라기보다 **대개 적용 레이어가 다른 기술입니다.**

---

## 로드 밸런싱: 왜 한 Pod에 몰리는가

"Kubernetes에서 gRPC 서버를 3개 띄웠는데 트래픽이 한 Pod에만 몰려요"는 gRPC 운영의 대표 질문입니다.

원인은 **HTTP/2의 장기 연결과 연결 단위 분산**의 조합입니다. gRPC 클라이언트는 연결 하나를 오래 유지하며 그 위에 수많은 요청을 다중화합니다. 그런데 L4 로드 밸런서나 Kubernetes ClusterIP Service는 **연결을 맺을 때** 대상을 고르므로, 한 번 연결된 클라이언트의 모든 요청이 같은 Pod로 갑니다. 나중에 Pod를 늘려도 기존 연결은 옮겨 가지 않습니다.[^grpc-lb]

| **해법** | **동작** | **장점** | **주의점** |
| --- | --- | --- | --- |
| L7 프록시 (Envoy, 서비스 메시) | HTTP/2를 해석해 요청(stream) 단위로 분산 | 클라이언트 수정이 필요 없음 | 프록시가 데이터 경로에 들어가 지연과 운영 대상이 늘어남 |
| 클라이언트 측 로드 밸런싱 | headless Service로 Pod IP 목록을 받아 클라이언트가 요청마다 고름(`round_robin`) | 추가 홉이 없어 빠름 | 언어별 클라이언트 설정이 필요하고, DNS 갱신 주기만큼 반영이 늦음 |
| 주기적 연결 재수립 | 서버가 일정 시간 후 연결을 정리(`MaxConnectionAge`)해 재연결을 유도 | 설정만으로 쏠림을 완화 | 근본 해결이 아니라 완화책 |

규모가 작으면 연결 재수립으로 완화하고, 서비스 메시가 이미 있으면 L7 분산을, 지연에 민감하면 클라이언트 측 분산을 고른다고 설명합니다.

---

## Deadline과 상태 코드

gRPC는 기본으로 deadline을 설정하지 않으므로, 지정하지 않으면 클라이언트가 응답을 무한정 기다릴 수 있습니다.[^grpc-deadlines] 그래서 모든 호출에 deadline을 거는 것이 운영 기본값입니다.

- **Deadline 초과:** 기한이 지나면 클라이언트는 `DEADLINE_EXCEEDED`로 호출을 실패 처리합니다.
- **Deadline 전파:** 서버가 하위 서비스를 다시 호출할 때 남은 시간을 넘겨, 상위가 이미 포기한 요청을 하위가 계속 처리하지 않게 합니다. gRPC는 절대 시각이 아니라 남은 시간(timeout)으로 변환해 전달하므로 서버 간 시계 차이의 영향을 받지 않습니다. Java와 Go는 기본으로 전파합니다.[^grpc-deadlines]
- **상태 코드:** HTTP 상태 코드 대신 `OK`, `NOT_FOUND`, `UNAVAILABLE`, `DEADLINE_EXCEEDED`, `RESOURCE_EXHAUSTED` 같은 gRPC 상태 코드를 씁니다.[^grpc-status] 재시도는 `UNAVAILABLE`처럼 일시적인 실패에만 걸고, `INVALID_ARGUMENT` 같은 영구 실패는 재시도하지 않습니다.

---

## gRPC 사용 시 주의점

- **브라우저 제약:** 브라우저는 HTTP/2 프레임을 직접 제어할 수 없어 gRPC를 그대로 쓰기 어렵습니다. gRPC-Web과 이를 변환하는 프록시를 두거나, gRPC-Gateway나 Envoy로 HTTP/JSON API를 함께 노출(트랜스코딩)하는 방식을 씁니다.
- **디버깅 난이도:** JSON보다 사람이 바로 읽기 어렵기 때문에 툴링 의존도가 높습니다.
- **스키마 관리:** `.proto` 변경 시 필드 번호를 재사용하거나 바꾸지 않는 등 하위 호환성을 지켜야 합니다.
- **인증/보안:** gRPC는 TLS를 강하게 권장하지만, 모든 gRPC 연결이 무조건 TLS만 가능한 것은 아닙니다. 채널 credential, call credential, TLS, ALTS 등 여러 인증 메커니즘이 있습니다.[^grpc-auth]
- **스트리밍 운영:** 스트리밍 RPC는 flow control, timeout, cancellation, backpressure를 함께 고려해야 합니다.[^grpc-flow-control]

---

## 적합한 사용 사례

- **gRPC가 맞는 경우:** 마이크로서비스 내부 통신, 고빈도 저지연 호출, 실시간 스트리밍, 다중 언어 서비스 간 인터페이스 통일
- **REST가 나은 경우:** 브라우저에서 바로 호출하는 공개 API, curl로 쉽게 테스트해야 하는 환경, JSON 중심 생태계와 문서화 도구가 중요한 경우

---

## 면접 포인트

- **gRPC는 Protocol Buffers + 코드 생성 + HTTP/2 기반 RPC 프레임워크로 설명하는 것이 깔끔합니다.**
- **성능 장점은 바이너리 직렬화와 HTTP/2에서 오지만, 실제 차이는 워크로드에 따라 달라진다고 설명합니다.**
- **내부 서비스 통신에는 강하지만, 외부 공개 API는 REST가 더 자연스러운 경우가 많습니다.**
- **스트리밍과 타입 안정성이 gRPC의 큰 강점입니다.**
- **보안은 TLS를 자주 쓰지만, 인증 메커니즘은 TLS 외에도 여러 가지가 있다는 점을 알아 둡니다.**
- **HTTP/2 장기 연결 때문에 L4 분산에서는 부하가 한 Pod에 몰리므로, L7 프록시나 클라이언트 측 분산으로 해결합니다.**
- **모든 호출에 deadline을 걸고 하위 호출로 전파하며, 재시도는 일시적 실패 상태 코드에만 겁니다.**

---

## 참고 자료

[^grpc-home]: [gRPC](https://grpc.io/)
[^grpc-intro]: [gRPC Docs, "Introduction to gRPC"](https://grpc.io/docs/what-is-grpc/introduction/)
[^grpc-auth]: [gRPC Docs, "Authentication"](https://grpc.io/docs/guides/auth/)
[^grpc-flow-control]: [gRPC Docs, "Flow Control"](https://grpc.io/docs/guides/flow-control/)
[^grpc-g]: [gRPC GitHub, "'g' stands for something different every gRPC release"](https://github.com/grpc/grpc/blob/master/doc/g_stands_for.md)
[^grpc-lb]: [gRPC Blog, "gRPC Load Balancing"](https://grpc.io/blog/grpc-load-balancing/)
[^grpc-deadlines]: [gRPC Docs, "Deadlines"](https://grpc.io/docs/guides/deadlines/)
[^grpc-status]: [gRPC Docs, "Status Codes"](https://grpc.io/docs/guides/status-codes/)
