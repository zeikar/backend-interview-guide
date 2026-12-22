---
title: Redis
description: Redis 면접 질문인 단일 스레드인데 빠른 이유, RDB와 AOF 영속성 차이, MULTI/EXEC 트랜잭션의 한계, 분산 락이 만료될 때의 문제와 fencing token을 다룹니다.
parent: 데이터베이스
nav_order: 12
---

# Redis

## 목차

- [Redis란](#redis란)
- [Redis의 핵심 특징](#redis의-핵심-특징)
- [단일 스레드인데 왜 빠른가](#단일-스레드인데-왜-빠른가)
- [대표 데이터 구조와 사용처](#대표-데이터-구조와-사용처)
- [영속성: RDB와 AOF](#영속성-rdb와-aof)
- [고가용성과 확장](#고가용성과-확장)
- [트랜잭션과 원자성](#트랜잭션과-원자성)
- [분산 락과 주의점](#분산-락과-주의점)
- [한계와 주의점](#한계와-주의점)
- [적합한 사용 사례](#적합한-사용-사례)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## Redis란

**Redis** 는 인메모리 데이터 구조 저장소입니다. 문자열, 해시, 리스트, 셋, 정렬된 셋, 스트림 같은 다양한 자료구조를 제공하는 것이 큰 특징입니다.[^redis-data-types]

Redis를 설명할 때 핵심은 다음 세 가지입니다.

- **메모리 기반이고, 명령을 한 스레드에서 순서대로 실행해 빠릅니다.**
- **자료구조가 다양합니다.**
- **캐시 외에도 큐, 세션, 집계, 실시간 기능에 널리 쓰입니다.**

이 문서는 **Redis의 자료구조, 실행 모델, 영속성, 고가용성, 분산 락**을 다룹니다. 캐시 패턴과 무효화 같은 캐시 일반론은 [캐싱 (Caching)](caching.md) 문서에서 다룹니다.

Redis 라이선스가 바뀐 뒤 Linux Foundation 산하에서 BSD 라이선스 포크인 Valkey가 나왔고, 이 변화는 관리형 서비스에서 어떤 엔진을 고를지에도 영향을 줍니다.[^redis-licenses][^valkey] 면접에서는 "핵심 명령과 자료구조는 대부분 호환되고, 차이는 라이선스·운영 주체·이후 추가된 기능"이라고 정리하면 충분합니다.

---

## Redis의 핵심 특징

- **인메모리 저장:** 디스크 기반 DB보다 지연 시간이 낮은 편입니다.
- **다양한 자료구조:** 리더보드, 집계, 큐 같은 패턴을 직접 구현하기 좋습니다.[^redis-data-types]
- **선택 가능한 영속성:** RDB 스냅샷과 AOF를 조합하거나 아예 끌 수 있습니다.
- **간단한 운영 모델:** 단일 인스턴스부터 replica, Sentinel, Cluster까지 확장할 수 있습니다.[^redis-replication][^redis-sentinel]
- **원자적 명령:** 개별 명령은 원자적으로 실행됩니다.

면접에서는 Redis를 자료구조 중심으로 다양한 문제를 풀 수 있는 저장소로 설명합니다.

---

## 단일 스레드인데 왜 빠른가

"Redis는 싱글 스레드인데 왜 빠른가요?"는 Redis 면접에서 가장 자주 나오는 질문입니다. 답은 세 가지로 정리할 수 있습니다.[^redis-latency]

- **메모리에서 끝나는 연산:** 대부분의 명령이 디스크 I/O 없이 메모리 자료구조만 건드리므로 한 명령의 처리 시간이 매우 짧습니다.
- **이벤트 루프와 I/O 멀티플렉싱:** 하나의 스레드가 epoll 같은 멀티플렉싱으로 수많은 연결을 감시하고, 준비된 요청을 차례로 처리합니다. 소켓 읽기·쓰기에서 블로킹되지 않으므로 한 스레드로도 높은 처리량이 나옵니다.
- **락과 컨텍스트 스위칭이 없음:** 명령이 순서대로 하나씩 실행되므로 자료구조에 락을 걸 필요가 없고, 그 덕에 개별 명령의 원자성이 자연스럽게 보장됩니다.

**"그럼 멀티 스레드는 전혀 안 쓰나요?"** Redis 6부터 **네트워크 읽기·쓰기를 I/O 스레드로 분산하는 옵션**이 생겼지만 **명령 실행 자체는 여전히 메인 스레드 하나**가 맡습니다.[^redis-6] 백그라운드 스레드는 디스크 fsync나 `UNLINK` 같은 지연 삭제에도 쓰입니다.

이 구조의 대가는 **느린 명령 하나가 모든 클라이언트를 막는다**는 점입니다.

- `KEYS *`, 큰 컬렉션의 `SMEMBERS`/`HGETALL`, 오래 도는 Lua 스크립트는 그동안 다른 요청을 전부 대기시킵니다.
- 운영에서는 `KEYS` 대신 커서 기반 `SCAN`을 쓰고,[^redis-scan] 큰 키 삭제는 `DEL` 대신 백그라운드에서 메모리를 회수하는 `UNLINK`를 씁니다.[^redis-unlink]
- 느린 명령은 `SLOWLOG`로 추적합니다.

---

## 대표 데이터 구조와 사용처

| **자료구조** | **용도 예시** |
| --- | --- |
| String | 캐시, 카운터, 간단한 상태값 |
| Hash | 사용자 프로필, 속성 묶음 |
| List | 간단한 큐, 작업 대기열 |
| Set | 중복 제거, 태그, 집합 연산 |
| Sorted Set | 리더보드, 순위, score 기반 정렬 |
| Stream | 이벤트 스트림, 소비 그룹 기반 처리 |
| Bitmap / HyperLogLog | 비트 연산, 근사 집계 |
| Geospatial | 반경 내 위치 검색 |

Redis 8부터는 JSON, 시계열, Bloom filter 같은 확률형 자료구조, 벡터 검색용 자료구조도 본체에 포함됩니다.[^redis-data-types][^redis-licenses]

특히 면접에서 자주 나오는 예시는 다음입니다.

- **String:** 조회 결과 캐시
- **Sorted Set:** 게임 랭킹
- **Set:** 중복 사용자 추적
- **Stream:** 이벤트 파이프라인이나 소비자 그룹 처리[^redis-streams]

---

## 영속성: RDB와 AOF

"Redis가 죽으면 데이터는 어떻게 되나요?"에는 영속성 방식별로 유실 범위를 나눠 답합니다.[^redis-persistence]

| **방식** | **동작** | **장점** | **단점** |
| --- | --- | --- | --- |
| RDB | 주기적으로 `fork()` 한 자식 프로세스가 메모리 스냅샷을 파일로 저장 | 파일이 작아 백업과 재시작이 빠름 | 마지막 스냅샷 이후 수 분의 데이터가 유실될 수 있음 |
| AOF | 쓰기 명령을 로그에 계속 추가하고 재시작 시 재실행 | 유실 범위가 작음 | 파일이 크고, fsync 정책에 따라 쓰기 성능이 달라짐 |
| RDB + AOF | 둘 다 사용, 재시작 시 AOF 우선 | 내구성과 백업 편의 둘 다 확보 | 설정과 디스크 사용량 증가 |
| 영속성 끔 | 메모리에만 보관 | 가장 빠름 | 재시작 시 전부 사라짐, 순수 캐시 용도 |

AOF의 내구성은 `appendfsync` 설정으로 결정됩니다.

- **`always`:** 매 쓰기마다 fsync, 가장 안전하지만 매우 느림
- **`everysec` (기본값):** 1초마다 fsync, 장애 시 최대 약 1초분 유실
- **`no`:** fsync를 OS에 맡김, 가장 빠르지만 유실 범위를 예측하기 어려움

AOF는 계속 커지므로 현재 상태를 만드는 최소 명령으로 다시 쓰는 **rewrite** 를 백그라운드에서 수행합니다.

운영에서 자주 나오는 함정은 **fork 비용**입니다. RDB 저장과 AOF rewrite 모두 `fork()`를 쓰므로, 데이터가 크면 fork 자체가 메인 스레드를 잠시 멈추고, 저장 중 쓰기가 많으면 copy-on-write로 복사되는 페이지가 늘어 메모리 사용량이 크게 뛸 수 있습니다.[^redis-latency] 그래서 `maxmemory`를 물리 메모리에 꽉 채워 잡지 않고 여유를 남겨 둡니다.

---

## 고가용성과 확장

Redis는 기본적으로 primary-replica 복제를 지원합니다.[^redis-replication]

- **Primary:** 쓰기 처리
- **Replica:** 복제본 읽기나 장애 대비

고가용성을 위해서는 Sentinel을 사용할 수 있습니다.[^redis-sentinel]

- master/replica 모니터링
- 장애 감지
- 자동 failover
- 클라이언트에 현재 primary 정보 제공

더 큰 규모에서는 Redis Cluster로 샤딩 기반 확장을 할 수 있습니다. 키 공간을 16384개의 hash slot으로 나눠 노드에 배분하고, 여러 키를 다루는 명령이나 트랜잭션은 **모든 키가 같은 slot에 있을 때만** 실행됩니다. 함께 다룰 키는 `user:{123}:cart`, `user:{123}:profile`처럼 hash tag `{...}`로 같은 slot에 모읍니다.[^redis-cluster]

다만 중요한 제약도 있습니다.

- Redis 복제는 비동기이므로 장애 순간의 acknowledged write가 모두 보존된다고 보장할 수는 없습니다.[^redis-sentinel]
- 고가용성과 데이터 보존 보장은 분리해서 생각해야 합니다.

---

## 트랜잭션과 원자성

Redis는 `MULTI` / `EXEC`를 통해 여러 명령을 하나의 실행 단위처럼 다룰 수 있습니다.[^redis-transactions]

하지만 관계형 DB 트랜잭션과는 차이가 있습니다.

- **개별 명령은 원자적**
- **여러 명령을 큐잉 후 순서대로 실행 가능**
- **실패 시 자동 rollback은 없음:** 문법 오류처럼 큐잉 단계에서 걸리는 오류는 `EXEC` 전체를 거부하지만, 실행 중 특정 명령이 실패해도 나머지 명령은 계속 실행됩니다.

그래서 Redis 트랜잭션은 "일괄 실행은 가능하지만, RDBMS처럼 rollback이 있는 ACID 트랜잭션은 아니다"라고 설명합니다.

읽은 값을 바탕으로 조건부로 쓰려면 `WATCH`로 키를 감시하다가 `EXEC` 전에 다른 클라이언트가 바꿨으면 트랜잭션을 취소시키는 **낙관적 잠금(CAS)** 을 쓰거나,[^redis-transactions] 읽기-판단-쓰기를 서버에서 한 번에 실행하는 Lua 스크립트를 씁니다.

---

## 분산 락과 주의점

Redis로 분산 락을 구현하는 기본형은 다음과 같습니다.[^redis-dlock]

```text
SET lock:order:42 <random-token> NX PX 30000
```

- **`NX`:** 키가 없을 때만 설정해 한 클라이언트만 락을 얻게 합니다.
- **`PX`:** 만료 시간을 둬 락 보유자가 죽어도 락이 영원히 남지 않게 합니다.
- **해제:** 값이 내 토큰과 같을 때만 삭제합니다(Lua 스크립트로 비교 후 삭제). 그냥 `DEL`하면 내 락이 만료된 뒤 다른 클라이언트가 잡은 락을 지울 수 있습니다.

**"락이 만료됐는데 작업이 아직 안 끝났다면요?"** 그 사이 다른 클라이언트가 락을 얻어 두 작업이 겹칠 수 있습니다. 장애 조치 때도 같은 문제가 생길 수 있습니다.

- GC pause, 네트워크 지연, 느린 외부 호출로 작업이 TTL을 넘기면, 락이 풀린 사이 다른 클라이언트가 락을 얻어 **두 클라이언트가 동시에 락을 가진 것처럼** 동작합니다.
- 비동기 복제 환경에서는 primary가 락 키를 복제하기 전에 죽고 replica가 승격되면 같은 락을 다른 클라이언트가 다시 얻을 수 있습니다.

대응은 다음 순서로 설명합니다.

- **Fencing token:** 락을 얻을 때마다 단조 증가하는 번호를 받고, 실제로 데이터를 쓰는 저장소가 **더 작은 번호의 쓰기를 거부**하게 합니다. 락이 겹쳐도 늦게 깨어난 옛 보유자의 쓰기가 막힙니다. Redis 공식 문서도 정합성이 중요하면 fencing token을 구현하라고 권합니다.[^redis-dlock]
- **Lease 연장:** 작업 중 주기적으로 TTL을 연장할 수 있지만, 프로세스가 살아 있다고 락이 유지된다고 가정하면 안 됩니다.
- **Redlock:** 독립된 여러 Redis 노드의 과반에서 락을 얻는 알고리즘입니다. 다만 시계와 타이밍 가정에 기대므로 fencing 없이는 정합성을 보장할 수 없다는 비판(Martin Kleppmann)과 반론(antirez)이 공식 문서에 함께 소개되어 있습니다.[^redis-dlock]

Redis 락은 **중복 실행을 줄이는 효율 목적**에 잘 맞고, 정합성이 핵심이라면 DB의 UNIQUE 제약이나 행 락, 또는 etcd·ZooKeeper 같은 합의 기반 시스템을 쓰고, 그래도 Redis를 쓴다면 fencing token을 함께 두는 편이 안전합니다. DB 쪽 선택지는 [데이터베이스 동시성 제어와 락 (Concurrency Control and Locking)](concurrency-control-and-locking.md) 문서와 연결됩니다.

---

## 한계와 주의점

- **메모리 한계:** 데이터가 전부 메모리에 올라가므로 메모리 비용이 크고 eviction 정책이 중요합니다.
- **캐시 정합성:** 원본 DB와 캐시 간 무효화 전략을 잘못 잡으면 stale data가 생깁니다.
- **큰 키와 느린 명령:** 큰 hash, list, set 하나나 O(N) 명령이 메인 스레드를 막아 전체 지연을 키울 수 있습니다.
- **영속성 트레이드오프:** AOF, RDB 설정에 따라 성능과 데이터 보존 수준이 달라지고, fork 시 메모리 여유가 필요합니다.
- **메시지 시스템 대체 한계:** Pub/Sub은 구독자가 없으면 메시지가 사라지고, Stream은 영속 로그를 제공하지만 메모리 기반입니다. 장기 보존, 대량 재처리, 파티션 확장이 필요하면 Kafka 같은 전용 브로커가 맞습니다.

---

## 적합한 사용 사례

- 캐시 계층
- 세션 저장소
- 분산 락 (효율 목적)
- 리더보드
- 실시간 집계
- 간단한 큐와 이벤트 처리

실무에서는 Redis를 메인 DB로 쓰기보다, **느린 저장소 앞단의 가속 계층** 또는 **고속 상태 저장소**로 두는 경우가 많습니다.

---

## 면접 포인트

- **Redis가 빠른 이유는 메모리 연산, 이벤트 루프 기반 I/O 멀티플렉싱, 락이 없는 단일 스레드 명령 실행이고, 그 대가로 느린 명령 하나가 전체를 막습니다.**
- **영속성은 RDB(스냅샷, 수 분 유실 가능)와 AOF(`everysec` 기본, 약 1초 유실)로 나누고, fork 시 메모리 여유가 필요하다는 점까지 말합니다.**
- **개별 명령의 원자성과 RDBMS 트랜잭션은 구분하고, 조건부 쓰기는 `WATCH`나 Lua로 처리합니다.**
- **Sentinel은 고가용성, Cluster는 hash slot 기반 샤딩이며, 비동기 복제라 failover 순간 write 유실 가능성이 있습니다.**
- **분산 락은 TTL 만료와 failover로 겹칠 수 있으므로, 정합성이 필요하면 fencing token이나 DB 제약을 함께 씁니다.**

---

## 참고 자료

[^redis-data-types]: [Redis Docs, "Redis data types"](https://redis.io/docs/latest/develop/data-types/)
[^redis-licenses]: [Redis, "Licenses"](https://redis.io/legal/licenses/)
[^valkey]: [Valkey, "Valkey"](https://valkey.io/)
[^redis-latency]: [Redis Docs, "Diagnosing latency issues"](https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/)
[^redis-6]: [Redis Blog, "Diving Into Redis 6.0"](https://redis.io/blog/diving-into-redis-6/)
[^redis-scan]: [Redis Docs, "SCAN"](https://redis.io/docs/latest/commands/scan/)
[^redis-unlink]: [Redis Docs, "UNLINK"](https://redis.io/docs/latest/commands/unlink/)
[^redis-streams]: [Redis Docs, "Redis Streams"](https://redis.io/docs/latest/develop/data-types/streams/)
[^redis-persistence]: [Redis Docs, "Redis persistence"](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)
[^redis-cluster]: [Redis Docs, "Redis cluster specification"](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
[^redis-transactions]: [Redis Docs, "Transactions"](https://redis.io/docs/latest/develop/using-commands/transactions/)
[^redis-dlock]: [Redis Docs, "Distributed Locks with Redis"](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)
[^redis-replication]: [Redis Docs, "Redis replication"](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/)
[^redis-sentinel]: [Redis Docs, "High availability with Redis Sentinel"](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/)
