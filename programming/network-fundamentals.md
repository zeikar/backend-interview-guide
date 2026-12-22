---
title: 네트워크 기초 (Network Fundamentals)
description: 브라우저에 URL을 치면 무슨 일이 일어나는지를 DNS, TCP, TLS, HTTP 순서로 답하고, TIME_WAIT 누적, HTTP/2와 HTTP/3 차이, 502 원인 같은 경력직 꼬리질문까지 설명합니다.
parent: 프로그래밍
nav_order: 6
---

# 네트워크 기초 (Network Fundamentals)

## 목차

- [네트워크 기초를 왜 묻는가](#네트워크-기초를-왜-묻는가)
- [브라우저에 URL을 치면 무슨 일이 일어나나요](#브라우저에-url을-치면-무슨-일이-일어나나요)
- [DNS: 이름을 주소로 바꾸기](#dns-이름을-주소로-바꾸기)
- [TCP: 연결 맺고 끊기](#tcp-연결-맺고-끊기)
  - [TCP와 UDP](#tcp와-udp)
  - [3-way handshake와 두 개의 대기열](#3-way-handshake와-두-개의-대기열)
  - [TIME_WAIT과 CLOSE_WAIT](#time_wait과-close_wait)
  - [흐름 제어와 혼잡 제어](#흐름-제어와-혼잡-제어)
- [TLS: 암호화 채널 만들기](#tls-암호화-채널-만들기)
- [HTTP: 1.1, 2, 3의 차이](#http-11-2-3의-차이)
- [로드 밸런서와 서버 구간](#로드-밸런서와-서버-구간)
- [느리거나 실패할 때 구간 좁히기](#느리거나-실패할-때-구간-좁히기)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 네트워크 기초를 왜 묻는가

"브라우저에 URL을 치면 무슨 일이 일어나나요?"는 신입과 경력 면접에 모두 나오는 질문입니다. 경력 면접에서는 순서를 외웠는지보다 다음을 확인합니다.

- **전체 흐름:** 요청 하나가 거치는 단계를 빠짐없이 말할 수 있는가
- **비용 감각:** 어느 단계에서 왕복(RTT)이 생기고, 무엇으로 줄이는지 아는가
- **장애 분석:** 연결 실패, 지연, 502를 보고 어느 구간인지 좁힐 수 있는가

이 문서는 **요청 하나가 서버에 닿았다가 돌아오기까지의 프로토콜 동작**을 다룹니다. 서버가 많은 소켓을 처리하는 방식은 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md), VPC와 서브넷 구성은 [네트워크 설계 (Network Design)](../cloud/network-design.md), 분산 알고리즘과 헬스 체크는 [로드 밸런싱 (Load Balancing)](../system-design/load-balancing.md)에서 다룹니다.

---

## 브라우저에 URL을 치면 무슨 일이 일어나나요

처음에는 전체 흐름을 2분 안에 끝까지 말하고, 면접관이 고른 단계를 깊게 설명합니다. `https://example.com/products`를 입력했다면 다음 순서로 답합니다.

1. **URL 해석:** 브라우저가 스킴, 호스트, 경로를 나누고 쓸 수 있는 캐시 응답이 있는지 봅니다. HSTS 정책이 저장된 호스트라면 `http://`로 입력해도 연결 전에 `https://`로 바꿉니다.[^rfc6797]
2. **DNS 조회:** 호스트 이름을 IP 주소로 바꿉니다.
3. **TCP 연결:** 443 포트로 3-way handshake를 합니다.
4. **TLS 핸드셰이크:** 서버 인증서를 검증하고 암호화 키를 합의합니다.
5. **HTTP 요청:** 메서드, 경로, 헤더, 쿠키를 보냅니다.
6. **서버 처리:** CDN이나 로드 밸런서를 거쳐 애플리케이션이 캐시와 DB를 조회하고 응답을 만듭니다.
7. **렌더링:** 브라우저가 HTML과 CSS를 파싱해 DOM과 CSSOM을 만들고 레이아웃과 페인트를 합니다. 도중에 발견한 CSS, JavaScript, 이미지는 추가로 요청합니다.[^mdn-browser]

이미 열린 연결이 있으면 2~4단계를 건너뜁니다. HTTP/3를 쓰면 3단계와 4단계가 QUIC 핸드셰이크 하나로 합쳐집니다. 이 두 가지를 덧붙이면 연결 비용에 대한 꼬리질문으로 자연스럽게 이어집니다.

---

## DNS: 이름을 주소로 바꾸기

브라우저와 운영체제의 캐시에 주소가 없으면 재귀 리졸버(Recursive Resolver)에 묻습니다. 통신사나 회사의 DNS 서버, `8.8.8.8` 같은 공개 DNS가 이 역할을 합니다.

리졸버도 캐시가 없으면 루트 서버, `.com` 같은 TLD 서버, 해당 도메인의 권한 서버(Authoritative Server)에 차례로 물어 답을 찾습니다. 받은 레코드는 **TTL** 동안 캐시에 둡니다.[^rfc1034]

자주 나오는 꼬리질문은 다음과 같습니다.

- **"DNS는 UDP만 쓰나요?"** 일반 조회는 주로 UDP로 하지만, 응답이 잘렸다는 표시(TC 비트)를 받으면 TCP로 다시 묻습니다. 표준은 두 가지를 모두 지원하도록 요구합니다.[^rfc7766] 방화벽에서 TCP 53번 포트를 막으면 응답이 큰 도메인만 조회에 실패할 수 있습니다.
- **"DNS 레코드를 바꿨는데 왜 예전 서버로 요청이 가나요?"** 리졸버와 클라이언트가 TTL 동안 옛 주소를 캐시하기 때문입니다. 이미 맺은 연결도 끊길 때까지 옛 서버를 씁니다. 그래서 전환하기 전에 TTL을 미리 줄이고, 옛 서버는 트래픽이 빠질 때까지 남겨 둡니다. 장애 조치 관점은 [장애 대응과 DR (Disaster Recovery)](../cloud/disaster-recovery.md)에서 다룹니다.

---

## TCP: 연결 맺고 끊기

### TCP와 UDP

| **항목** | **TCP** | **UDP** |
| --- | --- | --- |
| 연결 | 핸드셰이크로 연결을 맺음 | 연결 없이 보냄 |
| 신뢰성 | 순서 보장, 유실 시 재전송 | 보장하지 않음 |
| 전송량 조절 | 흐름 제어, 혼잡 제어 | 없음, 필요하면 애플리케이션이 구현 |
| 데이터 단위 | 바이트 스트림(메시지 경계 없음) | 데이터그램(메시지 경계 있음) |
| 대표 사용처 | HTTP/1.1, HTTP/2, DB 연결 | DNS, 실시간 음성·영상, QUIC |

"UDP가 더 빠르다"로 끝내기보다 **필요한 보장만 직접 구현할 수 있다**고 설명합니다. QUIC이 UDP 위에 재전송과 혼잡 제어를 새로 만든 대표 사례입니다.

### 3-way handshake와 두 개의 대기열

클라이언트가 `SYN`을 보내면 서버가 `SYN-ACK`로 답하고, 클라이언트가 `ACK`를 보내면 연결이 맺어집니다. 양쪽이 서로의 시작 시퀀스 번호를 확인하려면 이 세 번이 필요합니다.

Linux 서버에서는 이 과정에 대기열 두 개가 관여합니다.

- **SYN 큐:** 아직 핸드셰이크가 끝나지 않은 연결. 가짜 `SYN`으로 이 큐를 채우는 공격이 SYN flood이고, Linux는 큐가 넘치면 SYN cookie로 대응합니다.[^kernel-ip-sysctl]
- **Accept 큐:** 핸드셰이크를 마치고 애플리케이션의 `accept()`를 기다리는 연결. 길이는 `listen()`의 `backlog`로 정하고, `somaxconn`을 넘을 수 없습니다.[^man-listen]

트래픽이 몰려 애플리케이션이 `accept()`를 제때 못 하면 accept 큐가 찹니다. 이때 커널이 연결 요청을 무시하면 클라이언트는 응답을 기다리다가 `SYN`을 다시 보냅니다. 첫 재전송까지 보통 1초가 걸리므로[^rfc6298] **애플리케이션 로그의 처리 시간은 짧은데 클라이언트가 느끼는 지연만 초 단위로 튀는** 현상이 나타납니다. `ss -lnt`의 `Recv-Q`(현재 대기 수)와 `Send-Q`(최대 길이)를 비교해 확인합니다.

큐를 늘리면 순간적인 폭주는 흡수할 수 있습니다. 하지만 처리 속도가 계속 부족하면 대기 시간만 길어지므로 인스턴스를 늘리거나 유입을 제한합니다.

### TIME_WAIT과 CLOSE_WAIT

연결을 끊을 때는 양쪽이 각각 `FIN`을 보내고 `ACK`를 받습니다. 두 상태는 이름이 비슷하지만 원인이 다릅니다.

| **항목** | **TIME_WAIT** | **CLOSE_WAIT** |
| --- | --- | --- |
| 생기는 쪽 | 연결을 **먼저 끊은** 쪽 | 상대가 먼저 끊은 뒤 **아직 닫지 않은** 쪽 |
| 의미 | 정상 종료 후 일정 시간 대기 | 애플리케이션이 소켓을 닫기를 기다림[^rfc9293] |
| 해소 | 시간이 지나면 사라짐(Linux는 약 60초[^linux-timewait]) | 애플리케이션이 `close()`할 때까지 남음 |
| 계속 쌓이면 | 연결을 재사용하지 않는지 확인 | 소켓을 닫지 않는 버그나 멈춘 스레드를 의심 |

**"TIME_WAIT은 왜 필요한가요?"** 마지막 `ACK`가 유실됐을 때 상대가 다시 보낸 `FIN`에 응답하고, 이전 연결의 늦은 패킷이 같은 주소와 포트를 쓰는 새 연결에 섞이지 않게 하려는 것입니다.

**"TIME_WAIT이 많으면 무엇이 문제인가요?"** 연결을 거는 쪽의 **임시 포트(Ephemeral Port)가 고갈**될 수 있습니다. TCP 연결은 출발지 IP, 출발지 포트, 목적지 IP, 목적지 포트의 조합으로 구분합니다. 출발지 IP와 목적지가 하나로 고정되면 출발지 포트 수가 곧 연결 수의 한도입니다.

Linux의 기본 임시 포트 범위는 32768~60999로 약 28,000개입니다.[^kernel-ip-sysctl] 연결을 건 쪽이 먼저 끊기까지 해서 포트가 60초씩 묶인다면, 같은 목적지로 새 연결을 **초당 약 470개**(28,000 ÷ 60)만 계속 만들어도 포트가 바닥납니다. 요청마다 연결을 새로 맺는 프록시나 외부 API 클라이언트가 이 한도에 걸리기 쉽습니다. 반면 서버가 443 포트로 받은 연결은 클라이언트마다 IP와 포트가 달라서 이 한도와 무관합니다.

대응은 다음 순서로 말합니다.

1. **연결 재사용:** 커넥션 풀과 keep-alive로 새 연결 자체를 줄입니다. 근본적인 해결책입니다.
2. **조합 늘리기:** 임시 포트 범위를 넓히거나 출발지 IP 또는 목적지를 늘립니다.
3. **커널 설정:** `tcp_tw_reuse`는 프로토콜상 안전할 때 TIME_WAIT 소켓을 새 연결에 재사용하게 합니다.[^kernel-ip-sysctl] 앞의 두 방법으로 부족할 때 영향을 확인하고 씁니다.

오래된 블로그에서 권하는 `tcp_tw_recycle`은 NAT 뒤의 클라이언트 연결이 실패하는 문제가 있었고 Linux 4.12에서 제거됐습니다.[^man-tcp] `tcp_fin_timeout`은 `FIN_WAIT_2` 상태의 시간을 정하는 값이라 TIME_WAIT 시간을 줄이지 못합니다.[^kernel-ip-sysctl]

### 흐름 제어와 혼잡 제어

- **흐름 제어 (Flow Control):** **받는 쪽**이 감당할 수 있는 만큼만 보냅니다. 수신자가 남은 버퍼 크기를 수신 윈도우(rwnd)로 알려 줍니다.
- **혼잡 제어 (Congestion Control):** **네트워크**가 감당할 수 있는 만큼만 보냅니다. 송신자가 혼잡 윈도우(cwnd)를 스스로 조절합니다.

실제 전송량은 두 윈도우 중 작은 값이 정합니다.[^rfc5681] 새 연결은 작은 cwnd로 시작해 `ACK`를 받으며 늘리는데, 이것이 **슬로 스타트(Slow Start)** 입니다. 연결을 재사용하면 핸드셰이크를 생략할 뿐 아니라, 이미 커진 cwnd로 데이터를 보낼 수 있습니다. 다만 Linux는 기본 설정에서 연결이 한동안 쉬면 cwnd를 다시 줄입니다.[^kernel-ip-sysctl]

---

## TLS: 암호화 채널 만들기

TLS는 세 가지를 보장합니다. 내용을 숨기는 **기밀성**, 변조를 알아채는 **무결성**, 접속한 서버가 진짜인지 확인하는 **인증**입니다.

TLS 1.3 핸드셰이크는 다음과 같이 설명합니다.

1. 클라이언트가 지원하는 암호 방식과 키 교환용 공개값을 보냅니다.
2. 서버가 자신의 공개값을 보내면 양쪽이 같은 대칭키를 계산할 수 있습니다. 이후 핸드셰이크 메시지부터 암호화합니다.
3. 서버가 인증서와 그 인증서의 개인키로 만든 서명을 암호화해 보냅니다.
4. 클라이언트가 인증서 체인, 도메인, 유효 기간, 서명을 검증하고, 이후 HTTP 데이터를 대칭키로 암호화해 주고받습니다.

**"왜 비대칭키와 대칭키를 같이 쓰나요?"** 비대칭키 방식은 미리 나눠 가진 비밀키가 없어도 키를 합의하고 서버를 인증할 수 있지만 느립니다. 그래서 핸드셰이크에만 쓰고, 양이 많은 본문은 빠른 대칭키로 암호화합니다.

**"TLS 1.2와 1.3은 무엇이 다른가요?"** 전체 핸드셰이크가 2-RTT에서 1-RTT로 줄었습니다. 서버의 RSA 키로 세션 키를 암호화해 보내던 방식도 없어졌습니다. 그래서 인증서를 쓰는 연결에서는 나중에 서버 개인키가 유출돼도 과거 트래픽을 복호화할 수 없습니다.[^rfc8446] 이 성질을 **순방향 비밀성(Forward Secrecy)** 이라고 합니다. TLS 1.2에서는 ECDHE 같은 키 교환 방식을 골라야 얻을 수 있었습니다.

**"0-RTT는 항상 켜면 좋은가요?"** 0-RTT는 이전에 접속한 서버에 첫 메시지부터 데이터를 실어 보내는 기능입니다. 공격자가 이 데이터를 가로채 다시 보내는 재전송 공격(Replay Attack)은 프로토콜 차원에서 막지 못합니다.[^rfc8446] 그래서 여러 번 실행해도 안전한 조회에만 허용하고, 결제 같은 요청에는 쓰지 않습니다.

TLS는 보통 로드 밸런서나 리버스 프록시에서 종료합니다. 인증서를 한곳에서 관리하고 L7 라우팅을 할 수 있어서입니다. 그 뒤 내부 구간도 암호화할지는 [보안 설계 (Security Design)](../system-design/security-design.md)의 신뢰 경계와 함께 판단합니다.

---

## HTTP: 1.1, 2, 3의 차이

버전이 바뀌어도 메서드, 상태 코드, 헤더의 의미는 그대로이고 **데이터를 실어 나르는 방식**이 달라집니다.

| **항목** | **HTTP/1.1** | **HTTP/2** | **HTTP/3** |
| --- | --- | --- | --- |
| 전송 계층 | TCP | TCP | QUIC (UDP 기반) |
| 형식 | 텍스트 | 바이너리 프레임 | 바이너리 프레임 |
| 동시 요청 | 연결 하나에서 사실상 한 번에 하나 | 연결 하나에 여러 스트림을 다중화 | 연결 하나에 여러 스트림을 다중화 |
| 헤더 압축 | 없음 | HPACK | QPACK |
| HOL blocking | HTTP 계층에서 발생 | TCP 계층에 남아 있음 | 스트림 사이에서는 해소 |

**HOL blocking(Head-of-Line Blocking)** 은 앞선 데이터가 늦어 뒤의 데이터까지 기다리는 현상입니다. 버전별 차이는 이 문제를 어디까지 풀었는지로 설명하면 명확합니다.

- **HTTP/1.1:** 응답은 요청 순서대로 와야 하므로[^rfc9112] 앞 응답이 느리면 뒤의 응답도 막힙니다. 브라우저는 도메인마다 연결을 여러 개 열어 우회합니다.
- **HTTP/2:** 요청마다 스트림을 나눠 HTTP 계층의 문제를 풀었습니다. 하지만 TCP는 연결 전체의 바이트 순서를 지키므로 패킷 하나만 유실돼도 재전송될 때까지 **모든 스트림이 멈춥니다.**[^rfc9113]
- **HTTP/3:** QUIC은 스트림별로 순서를 지키므로 유실된 패킷과 관계없는 스트림은 계속 진행합니다.[^rfc9114]

QUIC은 IP와 포트 대신 연결 ID로 연결을 식별합니다. 그래서 Wi-Fi에서 LTE로 바뀌어 IP가 달라져도 연결을 이어 갈 수 있습니다.[^rfc9000]

**새 연결에서 첫 응답을 받기까지 걸리는 왕복 횟수**도 비교해 둡니다. DNS 조회와 서버 처리 시간은 뺀 값입니다.

| **구성** | **연결 준비** | **요청과 응답** | **합계** |
| --- | --- | --- | --- |
| TCP + TLS 1.2 | 3 RTT | 1 RTT | 4 RTT |
| TCP + TLS 1.3 | 2 RTT | 1 RTT | 3 RTT |
| HTTP/3 (QUIC) | 1 RTT | 1 RTT | 2 RTT |
| 기존 연결 재사용 | 0 RTT | 1 RTT | 1 RTT |

RTT가 100ms인 해외 사용자라면 TCP와 TLS 1.3으로 연결을 새로 맺을 때 서버가 아무리 빨라도 300ms가 걸립니다. 그래서 CDN은 정적 파일뿐 아니라 캐시하지 않는 API 응답에도 도움이 됩니다. 사용자는 가까운 엣지와 짧은 RTT로 핸드셰이크를 하고, 엣지는 원본 서버와 이미 맺어 둔 연결을 재사용합니다.

**"그럼 내부 서비스도 HTTP/3로 바꿔야 하나요?"** 데이터센터 내부는 RTT가 짧고 패킷 유실이 적어 이점이 작습니다. HTTP/3의 효과는 모바일처럼 유실과 네트워크 전환이 잦은 구간에서 큽니다. UDP를 막는 네트워크도 있으므로 HTTP/2로도 접속할 수 있게 해 둡니다.

HTTP/2 연결 하나에 요청이 몰려 L4 분산이 치우치는 문제는 [로드 밸런싱 (Load Balancing)](../system-design/load-balancing.md)과 [gRPC](../cloud/grpc.md)에서 다룹니다.

---

## 로드 밸런서와 서버 구간

L7 로드 밸런서를 거치면 연결은 **클라이언트와 로드 밸런서 사이, 로드 밸런서와 서버 사이**의 두 개로 나뉩니다. 여기서 두 가지 문제가 자주 나옵니다.

**"배포도 없었는데 간헐적으로 502가 납니다."** 애플리케이션의 keep-alive 타임아웃이 로드 밸런서의 유휴 타임아웃보다 짧은지 확인합니다. 서버가 유휴 연결을 닫는 순간 로드 밸런서가 그 연결로 요청을 보내면 응답 대신 `RST`나 `FIN`을 받아 502가 됩니다. AWS ALB는 유휴 타임아웃이 기본 60초이고, 애플리케이션 쪽을 이보다 **길게** 잡도록 권장합니다.[^aws-alb-idle] 애플리케이션 서버의 기본값은 제품과 버전마다 다르므로 직접 확인합니다.

**"프록시를 앞에 뒀더니 서버 쪽에 새 연결이 너무 많습니다."** 클라이언트와 프록시 사이의 keep-alive는 프록시와 서버 사이에 적용되지 않습니다. 프록시에서 업스트림 연결 재사용을 따로 켰는지 확인합니다. Nginx는 버전에 따라 `keepalive`, `proxy_http_version`, `Connection` 헤더를 직접 설정해야 합니다.[^nginx-upstream]

배포 중에만 502가 난다면 원인이 다릅니다. 종료 중인 서버로 요청이 가는 문제이며 [Kubernetes](../cloud/kubernetes.md)의 롤링 업데이트에서 다룹니다.

---

## 느리거나 실패할 때 구간 좁히기

"API가 느립니다"라는 신고를 받으면 먼저 어느 구간이 느린지 나눕니다. `curl`은 단계별 누적 시간을 보여 줍니다.

```bash
# 각 값은 요청을 시작한 시점부터의 누적 시간(초)
curl -so /dev/null -w 'dns   %{time_namelookup}
tcp   %{time_connect}
tls   %{time_appconnect}
ttfb  %{time_starttransfer}
total %{time_total}
' https://www.wikipedia.org/

# 출력 예시
# dns   0.004022
# tcp   0.070203
# tls   0.150460
# ttfb  0.237041
# total 0.421280
```

누적값이므로 **앞 단계와의 차이**를 봅니다. 위 결과에서 TCP 연결은 약 66ms, TLS는 약 80ms입니다. TLS 1.3 연결이라 두 단계가 각각 1 RTT 정도이므로 RTT는 70ms 안팎으로 짐작할 수 있습니다. TLS 1.2라면 TLS 단계가 2 RTT입니다. `tls`에서 `ttfb`까지는 약 87ms인데, 여기서 RTT 하나를 빼면 20ms 정도만 남으므로 서버 처리 시간은 짧은 편입니다. 이 간격이 RTT보다 훨씬 크면 서버 내부 처리를 확인합니다.

실패했을 때는 오류 종류가 단서가 됩니다.

| **증상** | **뜻** | **먼저 확인할 것** |
| --- | --- | --- |
| Connection refused | 서버까지 갔지만 거절당함(`RST`) | 프로세스가 떠 있는지, 포트가 맞는지 |
| Connect timeout | `SYN`에 응답이 없음 | 보안 그룹과 방화벽, 라우팅, accept 큐 포화 |
| Connection reset | 맺은 연결이 도중에 끊김 | 프로세스 재시작, 유휴 타임아웃 불일치 |
| Read timeout | 연결은 됐지만 응답이 늦음 | 느린 쿼리, 스레드나 커넥션 풀 고갈 |
| 502 | 프록시가 서버에서 올바른 응답을 받지 못함 | 서버 종료, keep-alive 타임아웃 |
| 504 | 프록시가 서버를 기다리다 포기함 | 서버 처리 시간, 프록시 타임아웃 |

Connect timeout은 요청이 서버에 전달되기 전에 실패한 것이라 비교적 안전하게 재시도할 수 있습니다. Read timeout과 504, 요청을 보낸 뒤의 connection reset이나 502는 **서버가 이미 처리했을 수도 있어** 멱등하지 않은 요청을 그대로 재시도하면 중복 처리될 수 있습니다. 대응은 [멱등성과 재시도 (Idempotency and Retry)](../system-design/idempotency-and-retry.md)에서 다룹니다.

---

## 면접 포인트

- **URL 질문은 DNS, TCP, TLS, HTTP, 서버 처리, 렌더링 순서로 끝까지 말한 뒤, 면접관이 고른 단계를 깊게 설명합니다.**
- **TIME_WAIT은 먼저 끊은 쪽에 생기는 정상 상태이고, CLOSE_WAIT이 쌓이면 애플리케이션이 소켓을 닫지 않는 문제를 의심합니다.**
- **TIME_WAIT 누적의 실제 위험은 연결을 거는 쪽의 임시 포트 고갈이며, 커널 설정보다 연결 재사용이 먼저입니다.**
- **HTTP/2는 HTTP 계층의 HOL blocking을, HTTP/3는 TCP 계층의 HOL blocking까지 풀었습니다.**
- **연결을 새로 맺는 비용은 RTT 횟수로 설명하고, 이 비용을 줄이는 방법으로 keep-alive, 커넥션 풀, CDN을 듭니다.**
- **간헐적인 502는 애플리케이션의 keep-alive 타임아웃이 로드 밸런서의 유휴 타임아웃보다 짧은지부터 확인합니다.**
- **Connect timeout과 read timeout은 재시도했을 때의 위험이 다르다는 점까지 말합니다.**

---

## 참고 자료

[^rfc6797]: [RFC 6797, "HTTP Strict Transport Security (HSTS)"](https://www.rfc-editor.org/rfc/rfc6797.html)
[^mdn-browser]: [MDN Web Docs, "Populating the page: how browsers work"](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work)
[^rfc1034]: [RFC 1034, "Domain Names - Concepts and Facilities"](https://www.rfc-editor.org/rfc/rfc1034.html)
[^rfc7766]: [RFC 7766, "DNS Transport over TCP - Implementation Requirements"](https://www.rfc-editor.org/rfc/rfc7766.html)
[^kernel-ip-sysctl]: [Linux Kernel Documentation, "IP Sysctl"](https://docs.kernel.org/networking/ip-sysctl.html)
[^man-listen]: [Linux man-pages, "listen(2)"](https://man7.org/linux/man-pages/man2/listen.2.html)
[^rfc6298]: [RFC 6298, "Computing TCP's Retransmission Timer"](https://www.rfc-editor.org/rfc/rfc6298.html)
[^rfc9293]: [RFC 9293, "Transmission Control Protocol (TCP)"](https://www.rfc-editor.org/rfc/rfc9293.html)
[^linux-timewait]: [Linux Kernel Source, "include/net/tcp.h", `TCP_TIMEWAIT_LEN`](https://github.com/torvalds/linux/blob/master/include/net/tcp.h)
[^man-tcp]: [Linux man-pages, "tcp(7)"](https://man7.org/linux/man-pages/man7/tcp.7.html)
[^rfc5681]: [RFC 5681, "TCP Congestion Control"](https://www.rfc-editor.org/rfc/rfc5681.html)
[^rfc8446]: [RFC 8446, "The Transport Layer Security (TLS) Protocol Version 1.3"](https://www.rfc-editor.org/rfc/rfc8446.html)
[^rfc9112]: [RFC 9112, "HTTP/1.1"](https://www.rfc-editor.org/rfc/rfc9112.html)
[^rfc9113]: [RFC 9113, "HTTP/2"](https://www.rfc-editor.org/rfc/rfc9113.html)
[^rfc9114]: [RFC 9114, "HTTP/3"](https://www.rfc-editor.org/rfc/rfc9114.html)
[^rfc9000]: [RFC 9000, "QUIC: A UDP-Based Multiplexed and Secure Transport"](https://www.rfc-editor.org/rfc/rfc9000.html)
[^aws-alb-idle]: [AWS Docs, "Edit attributes for your Application Load Balancer"](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html)
[^nginx-upstream]: [Nginx Docs, "Module ngx_http_upstream_module", `keepalive`](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)
