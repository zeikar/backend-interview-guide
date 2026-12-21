---
title: Kafka (Apache Kafka)
description: Kafka 면접 질문에 자주 나오는 partition과 순서 보장, acks와 min.insync.replicas, rebalance, exactly-once 성립 조건을 다룹니다.
parent: 클라우드와 인프라
nav_order: 16
---

# Kafka (Apache Kafka)

## 목차

- [Kafka를 왜 면접에서 묻는가](#kafka를-왜-면접에서-묻는가)
- [핵심 개념](#핵심-개념)
- [파티션과 Consumer Group의 trade-off](#파티션과-consumer-group의-trade-off)
- [복제와 쓰기 보장](#복제와-쓰기-보장)
- [클러스터 메타데이터와 KRaft](#클러스터-메타데이터와-kraft)
- [Producer 관점](#producer-관점)
- [Consumer 관점](#consumer-관점)
- [Delivery Semantics](#delivery-semantics)
- [운영에서 자주 나는 실수](#운영에서-자주-나는-실수)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## Kafka를 왜 면접에서 묻는가

Kafka는 단순한 큐가 아니라 **높은 처리량을 유지하면서 이벤트를 오래 보존하고 재처리까지 고려하는 분산 로그**에 가깝습니다.[^kafka-design]

면접에서 Kafka를 묻는 이유도 여기에 있습니다.

- **비동기 처리:** 요청 경로에서 오래 걸리는 일을 분리할 수 있는가
- **확장성:** 파티션과 consumer group으로 수평 확장을 설명할 수 있는가
- **실패 모델:** 중복, 순서, 재시도, 재처리를 어떻게 다루는지 아는가
- **운영 지표:** lag, rebalance, ISR, under-replicated partition 같은 상태를 볼 줄 아는가

Kafka를 설명할 때는 **왜 이 시스템이 큐보다 로그에 가깝고, 왜 운영이 어려운지**까지 같이 말합니다.

이 문서는 [메시징 시스템 (Messaging System)](messaging-system.md) 문서의 Kafka 심화 버전입니다. 큐와 로그의 차이 같은 큰 그림은 그 문서에서 보고, 이벤트 스트림을 언제 쓸지 같은 설계 판단은 [메시징 및 이벤트 기반 아키텍처 (Event-Driven Architecture)](../system-design/event-driven-architecture.md) 문서를 봅니다. 여기서는 Kafka 자체의 동작과 운영을 더 깊게 봅니다. "디스크를 쓰는데 왜 빠른가"는 페이지 캐시, 제로 카피와 함께 [운영체제 기초 (Operating System Fundamentals)](../programming/operating-system-fundamentals.md#kafka는-디스크를-쓰는데-왜-빠른가요)에서 설명합니다.

---

## 핵심 개념

Kafka 면접은 아래 여섯 개 용어를 정확히 설명할 수 있는지부터 봅니다.

| **개념** | **의미** | **면접에서 확인하는 포인트** |
| --- | --- | --- |
| Topic | 메시지를 논리적으로 묶는 이름 | 어떤 업무 단위를 분리하는가 |
| Partition | Topic을 나눈 물리적 단위 | 병렬 처리와 순서 보장의 경계 |
| Offset | Partition 안에서의 위치 번호 | 어디까지 처리했는가 |
| Broker | Kafka 서버 노드 | 저장과 전달의 책임 주체 |
| Replica | Partition의 복제본 | 장애 시 데이터 유지 방식 |
| Consumer Group | Partition을 나눠 읽는 소비자 집합 | 확장과 중복 처리의 경계 |

Kafka는 topic 전체가 아니라 **partition 단위로 순서와 병렬성이 결정**됩니다.[^kafka-design]

- 같은 partition 안에서는 순서가 유지됩니다.
- 다른 partition 간에는 전역 순서를 기대하면 안 됩니다.
- consumer group 안에서는 partition이 consumer 하나에 배정되므로, partition 수가 병렬성의 상한을 만듭니다.[^kafka-consumer] Kafka 4.x에 추가된 share group(KIP-932)은 여러 consumer가 같은 partition을 레코드 단위 ack로 나눠 처리하는 큐 방식이라 이 제약의 예외입니다.[^kafka-42]

메시지는 읽어도 지워지지 않고 **보존 정책**에 따라 남습니다. topic마다 시간이나 크기 기준으로 오래된 segment를 지우는 retention과, key별 마지막 값만 남기는 log compaction(`cleanup.policy=compact`)을 고를 수 있습니다.[^kafka-design] compaction은 "사용자별 최신 상태" 같은 변경 로그를 무한히 쌓지 않고 보관할 때 씁니다.

즉, Kafka의 핵심은 "어떻게 많이 처리할 것인가"와 "어디까지 순서를 보장할 것인가"의 균형입니다.

---

## 파티션과 Consumer Group의 trade-off

Partition을 늘리면 처리량은 좋아질 수 있지만, 순서 보장 범위와 운영 비용이 함께 바뀝니다.

| **항목** | **Partition 수 증가** | **Consumer 수 증가** | **영향** |
| --- | --- | --- | --- |
| 처리량 | 일반적으로 증가 | partition 수 이하에서는 증가 | 병렬 처리 여지가 커짐 |
| 순서 보장 | 보장 범위가 더 잘게 쪼개짐 | partition 1개당 consumer 1개 원칙 유지 | 전역 순서는 더 멀어짐 |
| 리밸런스 비용 | 증가 가능 | 증가 가능 | group 조정 비용이 늘어남 |
| 운영 복잡도 | 증가 | 증가 | 핫 파티션, 불균형이 생기기 쉬움 |
| 유휴 자원 | 줄어들 수 있음 | partition보다 consumer가 많으면 생김 | consumer가 놀 수 있음 |

면접에서는 다음처럼 설명하면 충분합니다.

- **Partition을 늘리는 이유:** 더 많은 consumer가 병렬로 읽게 하려는 목적
- **Partition을 너무 많이 두면 안 되는 이유:** 메타데이터, 리밸런스, 리더 관리 비용이 늘어남
- **Consumer를 많이 두는 이유:** 처리량을 늘리려는 목적
- **Consumer가 partition보다 많을 때:** 더 많은 consumer가 idle 상태가 됨

실무에서는 key 분포가 중요합니다. 특정 key에 트래픽이 몰리면 partition이 충분히 많아도 한 partition에만 부하가 집중되는 현상이 생깁니다. 이 경우는 파티션 개수보다 **키 설계와 데이터 편향**을 먼저 봐야 합니다.

---

## 복제와 쓰기 보장

Kafka는 partition마다 leader replica와 follower replica를 둡니다. producer는 보통 leader에 쓰고, follower는 leader를 따라가며 복제본을 맞춥니다.[^kafka-design]

여기서 중요한 개념이 ISR(In-Sync Replicas)입니다.

- **ISR:** leader를 충분히 따라잡은 replica 집합
- **Replica가 ISR에서 빠지는 경우:** 장애가 났거나, 너무 늦게 따라오는 경우
- **복제의 목적:** leader 장애가 나도 커밋된 메시지를 잃지 않기 위함

Kafka의 쓰기 안정성을 판단할 때는 `acks`와 `min.insync.replicas`를 같이 봅니다.[^kafka-producer][^kafka-broker]

| **설정** | **의미** | **면접에서의 해석** |
| --- | --- | --- |
| `acks=0` | 응답을 거의 기다리지 않음 | 가장 빠르지만 손실 가능성이 큼 |
| `acks=1` | leader만 확인하면 성공 | leader 장애 시 손실 가능성이 있음 |
| `acks=all` | ISR 전체 확인을 기다림 | 가장 강한 기본 보장에 가까움 |
| `min.insync.replicas` | 성공으로 인정할 최소 ISR 수 | `acks=all`과 같이 봐야 의미가 있음 |

`acks=all` 외에도 다음을 함께 봅니다.

- replication factor가 너무 낮으면 실패 내성이 약합니다.
- `min.insync.replicas`가 낮으면 `acks=all`의 의미가 약해집니다.
- ISR이 줄어든 상태에서는 가용성과 내구성 사이의 선택이 드러납니다.

Kafka는 이 균형으로 "커밋된 메시지는 잃지 않되, 장애 상황에서는 일부 쓰기를 거부할 수 있다"는 모델을 택합니다.[^kafka-design]

---

## 클러스터 메타데이터와 KRaft

"partition leader는 누가 정하나요?", "ZooKeeper는 지금도 쓰나요?"는 Kafka 면접의 단골 꼬리질문입니다.

topic과 partition 목록, 각 partition의 leader와 ISR, broker 구성 같은 **클러스터 메타데이터**는 controller가 관리합니다. 예전에는 이 메타데이터를 외부 ZooKeeper 클러스터에 저장했지만, 지금은 Kafka 내부의 **KRaft(Kafka Raft)** 가 맡습니다. Kafka 4.0은 ZooKeeper 없이만 동작하는 첫 메이저 릴리스입니다.[^kafka-40]

- **Controller quorum:** 보통 3대나 5대의 controller가 Raft 합의로 하나의 active controller를 뽑고, 나머지는 즉시 이어받을 수 있는 대기 상태로 둡니다. 과반이 살아 있어야 동작하므로 3대면 1대, 5대면 2대 장애를 견딥니다.[^kafka-kraft]
- **메타데이터 로그:** 메타데이터 변경을 내부 topic(`__cluster_metadata`)에 로그로 기록하고, broker는 이 로그를 따라 읽어 상태를 맞춥니다. Kafka가 데이터를 다루는 방식(복제된 로그)을 메타데이터에도 그대로 적용한 셈입니다.

ZooKeeper를 걷어낸 이유는 다음과 같이 설명합니다.

- **운영 단순화:** 성격이 다른 분산 시스템 두 개를 따로 배포·모니터링·보안 설정할 필요가 없어집니다.
- **장애 복구 속도:** controller가 바뀔 때 새 controller가 ZooKeeper에서 전체 메타데이터를 다시 읽던 과정이 사라지고, 대기 controller가 이미 같은 로그를 따라와 있어 전환이 빠릅니다.
- **확장성:** 메타데이터 전파 병목이 줄어 클러스터가 감당할 수 있는 partition 수가 늘어납니다.

ZooKeeper 기반 클러스터는 먼저 KRaft로 마이그레이션해야 4.x로 올릴 수 있습니다.[^kafka-40]

---

## Producer 관점

Producer는 **순서와 중복을 어떻게 다룰지 결정하는 쪽**입니다.

- **`acks`:** 응답을 어디까지 기다릴지 정합니다.
- **`retries`:** 일시적 실패를 재시도할지 결정합니다.
- **`enable.idempotence`:** 중복 전송을 줄이기 위한 설정입니다.
- **`max.in.flight.requests.per.connection`:** 한 연결에서 미확인 요청을 몇 개까지 보낼지 정합니다.

Kafka 3.0부터 producer 기본값은 `acks=all`, `enable.idempotence=true`입니다.[^kafka-30-upgrade] 지금은 안전한 쪽이 기본이고 실무 사고는 주로 이 기본값을 성능 때문에 끄거나, 충돌하는 설정을 넣어 멱등성이 조용히 꺼지는 경우에 납니다. 공식 문서는 idempotence가 `acks=all`, `retries>0`, `max.in.flight.requests.per.connection<=5`를 요구하며, 충돌하는 설정이 있고 idempotence를 명시하지 않았으면 idempotence가 비활성화된다고 설명합니다.[^kafka-producer]

```properties
# 손실과 중복을 줄이는 producer 설정 (3.0+ 기본값을 명시적으로 고정)
acks=all
enable.idempotence=true
max.in.flight.requests.per.connection=5
# broker/topic 쪽: replication.factor=3, min.insync.replicas=2
```

idempotent producer는 producer ID와 partition별 sequence number로 broker가 재전송된 배치를 걸러내는 방식이라, **재시도로 생기는 중복과 순서 뒤틀림**을 막습니다. 애플리케이션이 같은 이벤트를 두 번 `send()`하는 중복은 막지 못합니다.

| **상황** | **결과** |
| --- | --- |
| idempotence를 명시적으로 끄고 재시도 | 재시도 때문에 중복이나 순서 뒤틀림이 생길 수 있음 |
| `acks=1`로 바꿔 빠르게 전송 | 지연은 줄지만 leader 장애 시 손실 가능 |
| `acks=all`인데 `min.insync.replicas=1` | ISR이 leader 하나로 줄어도 성공 처리되어 `acks=all`의 의미가 약해짐 |

Producer에서 자주 하는 실수는 다음입니다.

- 구버전 기본값(`acks=1`)을 설정 파일에 관성적으로 남겨 둠
- 처리량 튜닝 중 충돌 설정을 넣어 멱등성이 꺼진 것을 모름
- `acks`와 `min.insync.replicas`의 의미를 섞어서 설명함

면접에서는 "빠르게 보내는 설정"과 "안전하게 보내는 설정"을 구분해서 말합니다.

---

## Consumer 관점

Consumer는 **어디까지 읽었는지**를 관리하는 쪽입니다. Kafka에서는 이 경계가 offset입니다.[^kafka-consumer]

### Offset commit

오프셋 커밋은 처리 완료 지점을 저장하는 행위입니다. `commitSync()`를 쓸 때는 마지막으로 처리한 레코드의 다음 offset을 저장해야 합니다.[^kafka-consumer]

| **방식** | **장점** | **주의점** |
| --- | --- | --- |
| Auto commit | 구현이 단순함 | 처리 완료 전 커밋될 수 있음 |
| Manual commit | 제어가 명확함 | 코드가 조금 더 복잡함 |

Auto commit은 편하지만, 처리와 커밋이 어긋나기 쉽습니다. 그래서 부수 효과가 있는 작업, 예를 들어 DB write나 외부 API 호출이 섞이면 manual commit을 더 자주 검토합니다.

### Rebalance

Consumer group의 멤버십이 바뀌거나 구독 토픽이 바뀌면 rebalance가 일어납니다.[^kafka-rebalance][^kafka-consumer]

- consumer가 늘거나 줄 때
- partition 수가 바뀔 때
- subscription 대상이 바뀔 때

rebalance는 멈춤 시간과 중복 처리 가능성을 함께 가져오므로, consumer는 항상 idempotent하게 동작하도록 설계하는 편이 안전합니다.

전통적인 리밸런스는 group 전체가 partition을 내려놓고 다시 받는 방식이라 consumer 하나만 바뀌어도 전체가 잠깐 멈췄습니다. 이를 줄이는 방법이 두 가지 있습니다.

- **Cooperative rebalancing:** 옮겨야 하는 partition만 넘기고 나머지는 계속 처리합니다(`CooperativeStickyAssignor`).
- **새 consumer group 프로토콜 (KIP-848):** 할당 계산을 broker 쪽 group coordinator가 맡아 점진적으로 조정합니다. Java consumer 기본값은 `classic`이므로, 새 프로토콜을 쓰려면 `group.protocol=consumer`를 명시합니다.[^kafka-40][^kafka-consumer-configs]

### Lag

Lag은 보통 특정 partition의 end offset과 consumer group이 커밋했거나 현재 따라잡은 offset 사이의 차이로 설명합니다. 모니터링 도구마다 committed offset 기준인지, fetch position 기준인지 표현이 조금 다를 수 있지만, 실무에서는 "소비가 얼마나 뒤처졌는가"를 보는 지표로 이해하면 충분합니다.

- lag이 늘면 backlog가 쌓이고 있다는 뜻입니다.
- lag이 줄지 않으면 처리량이 부족하거나, rebalance 후 복구가 느린 것입니다.
- lag은 consumer health의 핵심 운영 지표입니다.

---

## Delivery Semantics

Kafka를 설명할 때 `at-most-once`, `at-least-once`, `exactly-once`를 구분할 수 있어야 합니다.

| **보장 방식** | **중복** | **손실** | **면접에서의 핵심 설명** |
| --- | --- | --- | --- |
| At-most-once | 없음 | 가능 | 먼저 커밋하거나 재시도 없이 흘림 |
| At-least-once | 가능 | 없음 | 처리 후 커밋하고 중복은 애플리케이션이 막음 |
| Exactly-once | 없음 | 없음 | Kafka 안에서 읽고 쓰는 구간에서 transaction으로 성립 |

"exactly-once는 어떤 조합에서 성립하나요?"라는 꼬리질문에는 다음 세 요소로 답합니다.[^kafka-design]

1. **Transactional producer:** `transactional.id`를 설정해 여러 partition에 대한 쓰기를 하나의 transaction으로 묶습니다.
2. **Offset commit도 같은 transaction에:** 입력 topic의 consumer offset 커밋을 출력 쓰기와 같은 transaction에 넣어, "읽고-가공하고-쓰기(consume-transform-produce)"가 함께 성공하거나 함께 취소되게 합니다.
3. **`isolation.level=read_committed`:** 하류 consumer가 커밋된 transaction의 메시지만 읽게 합니다. 기본값은 `read_uncommitted`라 명시해야 합니다.[^kafka-consumer-configs]

이 보장은 **Kafka에서 읽어 Kafka로 쓰는 구간**에 한정됩니다. 외부 DB나 API로 내보내는 sink는 Kafka transaction에 참여하지 않으므로, 출력과 offset을 같은 DB transaction에 저장하거나 멱등 쓰기(unique key, upsert)로 중복을 흡수해야 합니다. Kafka Streams는 `processing.guarantee=exactly_once_v2` 설정으로 이 조합을 대신 구성해 줍니다.

그래서 실무에서는 at-least-once를 기본으로 두고, 중요한 경로는 idempotency key, unique constraint, transactional outbox 같은 장치와 함께 설계합니다. 구현 패턴은 [분산 데이터 처리](../data-platform/distributed-data-processing.md) 문서에서 다룹니다.

delivery semantics는 "메시지가 한 번만 오느냐"보다 **중복과 손실 중 무엇을 더 견딜지**의 설계 문제입니다.

---

## 운영에서 자주 나는 실수

- **partition 수를 너무 적게 잡음:** 나중에 consumer를 늘려도 병렬성이 안 나옵니다.
- **핫 파티션을 놓침:** key 분포가 치우치면 일부 partition만 병목이 됩니다.
- **rebalance를 가볍게 봄:** 배포나 장애 때 consumer가 잠깐 멈추고 중복이 늘 수 있습니다.
- **auto commit을 과신함:** 처리 완료 전 offset이 저장되면 유실처럼 보일 수 있습니다.
- **구버전 기본값 `acks=1`을 관성적으로 유지함:** leader 장애 시 데이터 유실 위험이 커집니다.
- **lag만 보고 원인을 안 봄:** consumer 처리 지연인지, rebalance인지, broker 문제인지 구분해야 합니다.
- **ISR 축소를 무시함:** 클러스터는 살아 있어 보여도 쓰기 안정성은 떨어질 수 있습니다.

운영 관점에서는 "Kafka가 느리다"보다 **어느 지표가 먼저 망가졌는지**를 설명할 수 있어야 합니다.

---

## 면접 포인트

- **Kafka는 큐보다 분산 로그에 가깝고, 재처리와 순서 범위를 같이 설명해야 합니다.**
- **partition이 병렬성과 순서의 경계를 결정하므로, partition 수와 consumer group 크기를 함께 봐야 합니다.**
- **`acks`, `retries`, `enable.idempotence`, `min.insync.replicas`는 한 묶음으로 설명해야 합니다. 3.0부터 `acks=all`과 idempotence가 기본값입니다.**
- **메타데이터는 ZooKeeper가 아니라 KRaft controller quorum이 관리하며, 4.0부터 ZooKeeper 모드는 제거되었습니다.**
- **exactly-once는 transactional producer, offset을 포함한 transaction, `read_committed` 조합으로 Kafka 내부 구간에서 성립합니다.**
- **consumer는 offset commit과 rebalance를 이해하고 있어야 합니다.**
- **delivery semantics, lag, hot partition, ISR shrink까지 함께 설명합니다.**
- **Kafka를 설명할 때는 메시징 시스템 일반론에 더해 운영, 복제, offset까지 다룹니다.**

---

## 참고 자료

[^kafka-design]: [Apache Kafka Docs, "Design"](https://kafka.apache.org/44/design/design/)
[^kafka-producer]: [Apache Kafka Docs, "Producer Configs"](https://kafka.apache.org/44/configuration/producer-configs/)
[^kafka-consumer]: [Apache Kafka Javadoc, `KafkaConsumer`](https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaConsumer.html)
[^kafka-consumer-configs]: [Apache Kafka Docs, "Consumer Configs"](https://kafka.apache.org/44/configuration/consumer-configs/)
[^kafka-rebalance]: [Apache Kafka Docs, "Consumer Rebalance Protocol"](https://kafka.apache.org/44/operations/consumer-rebalance-protocol/)
[^kafka-broker]: [Apache Kafka Docs, "Broker Configs"](https://kafka.apache.org/44/configuration/broker-configs/)
[^kafka-kraft]: [Apache Kafka Docs, "KRaft"](https://kafka.apache.org/44/operations/kraft/)
[^kafka-30-upgrade]: [Apache Kafka Docs, "Upgrading to 3.0.0 — Notable changes"](https://kafka.apache.org/30/getting-started/upgrade/)
[^kafka-40]: [Apache Kafka Blog, "Apache Kafka 4.0.0 Release Announcement"](https://kafka.apache.org/blog/2025/03/18/apache-kafka-4.0.0-release-announcement/)
[^kafka-42]: [Apache Kafka Blog, "Apache Kafka 4.2.0 Release Announcement"](https://kafka.apache.org/blog/2026/02/17/apache-kafka-4.2.0-release-announcement/)
