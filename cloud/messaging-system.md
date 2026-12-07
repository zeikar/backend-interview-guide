---
title: 메시징 시스템 (Messaging System)
description: 큐 기반과 로그 기반 메시징의 차이, Kafka·RabbitMQ·SQS 비교, 전달 보장과 백프레셔 등 메시징 시스템 운영 핵심을 다룹니다.
parent: 클라우드와 인프라
nav_order: 15
---

# 메시징 시스템 (Messaging System)

## 목차

- [메시징 시스템이란](#메시징-시스템이란)
- [왜 메시징 시스템을 쓰는가](#왜-메시징-시스템을-쓰는가)
- [핵심 구성 요소](#핵심-구성-요소)
- [대표 메시징 패턴](#대표-메시징-패턴)
- [큐 기반과 로그 기반의 차이](#큐-기반과-로그-기반의-차이)
- [Kafka와 RabbitMQ](#kafka와-rabbitmq)
  - [Apache Kafka](#apache-kafka)
  - [RabbitMQ](#rabbitmq)
  - [Amazon SQS](#amazon-sqs)
  - [Kafka와 RabbitMQ 비교](#kafka와-rabbitmq-비교)
- [전달 보장과 운영 시 주의점](#전달-보장과-운영-시-주의점)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 메시징 시스템이란

**메시징 시스템(Messaging System)** 은 서비스나 애플리케이션이 메시지를 통해 비동기적으로 통신하도록 만드는 인프라 계층입니다. 요청을 즉시 처리하지 않고 큐나 로그에 적재한 뒤 나중에 소비할 수 있기 때문에, 생산자와 소비자의 실행 시점을 분리할 수 있습니다.

메시징 시스템은 특히 다음 상황에서 자주 등장합니다.

- 주문 생성 후 결제, 재고, 알림을 순차 또는 병렬로 처리할 때
- 트래픽 스파이크를 즉시 DB로 보내지 않고 버퍼링할 때
- 로그, 이벤트, 클릭스트림을 실시간 파이프라인으로 흘릴 때

이 문서는 **메시징 인프라를 고르고 운영하는 구현 관점**에 집중합니다. 어떤 흐름을 이벤트로 분리할지 같은 설계 판단은 [메시징 및 이벤트 기반 아키텍처 (Event-Driven Architecture)](../system-design/event-driven-architecture.md), 중복 소비를 어떻게 안전하게 만들지는 [멱등성과 재시도 (Idempotency and Retry)](../system-design/idempotency-and-retry.md) 문서와 같이 보면 경계가 분명합니다.

---

## 왜 메시징 시스템을 쓰는가

- **비동기 처리:** 요청 경로에서 오래 걸리는 작업을 분리해 응답 시간을 줄일 수 있습니다.
- **결합도 완화:** 생산자는 소비자의 내부 구현이나 처리 속도를 몰라도 됩니다.
- **버퍼링:** 갑작스러운 트래픽 증가를 큐나 로그가 흡수할 수 있습니다.
- **확장성:** 소비자 인스턴스를 늘려 병렬 처리량을 높일 수 있습니다.
- **재처리:** 일부 시스템은 이미 저장된 메시지를 다시 읽어 분석이나 복구에 활용할 수 있습니다.

메시징 시스템은 단순히 "큐 하나 추가"가 아니라, **동기 호출을 비동기 이벤트 흐름으로 바꾸는 설계 선택**입니다.

---

## 핵심 구성 요소

- **Producer:** 메시지를 생성해 브로커나 토픽으로 보냅니다.
- **Consumer:** 메시지를 읽고 실제 비즈니스 처리를 수행합니다.
- **Broker:** 메시지를 저장, 라우팅, 전달하는 서버입니다.
- **Queue:** 주로 작업 분산과 순차 처리를 위한 저장 단위입니다.
- **Topic:** 이벤트 스트림이나 pub/sub 구독의 중심 단위입니다.
- **Consumer Group:** 여러 컨슈머가 메시지를 나누어 처리하는 단위입니다. Kafka에서 특히 중요합니다.[^kafka-intro]

---

## 대표 메시징 패턴

### Point-to-Point

한 메시지를 한 소비자만 처리하는 모델입니다.

- **적합한 경우:** 작업 큐, 이미지 리사이징, 메일 발송, 배치 작업
- **핵심 포인트:** 메시지 분배와 재시도 전략이 중요합니다.

### Publish/Subscribe

하나의 이벤트를 여러 소비자가 각자 처리하는 모델입니다.

- **적합한 경우:** 주문 생성 후 결제 서비스, 알림 서비스, 통계 서비스가 각각 반응할 때
- **핵심 포인트:** 소비자 간 독립성을 확보하기 좋지만, 중복 처리 대비가 필요합니다.

### Event Streaming

이벤트를 일정 기간 저장해 두고, 여러 소비자가 오프셋 기준으로 읽는 모델입니다.[^kafka-intro]

- **적합한 경우:** 로그 수집, CDC, 실시간 분석, 이벤트 소싱
- **핵심 포인트:** 메시지 단순 전달보다 "이벤트 로그 보존과 재소비"에 강합니다.

이 문서는 메시징 패턴의 큰 그림에 집중합니다.  
window, watermark, stateful processing, Spark/Flink 비교처럼 "이벤트를 받아 실제 계산을 지속적으로 수행하는 모델"은 [스트림 처리 (Stream Processing)](../data-platform/stream-processing.md) 문서와 같이 보면 경계가 더 분명합니다.

---

## 큐 기반과 로그 기반의 차이

RabbitMQ와 Kafka 모두 브로커가 있는 시스템입니다. 둘을 가르는 기준은 브로커 유무가 아니라 **메시지를 소비한 뒤에 어떻게 되는가**입니다. 시스템 디자인 문서의 "메시지 큐 중심 vs 이벤트 스트림 중심"과 같은 구분입니다.

| **항목** | **큐 기반 (소비 후 삭제)** | **로그 기반 (보존 후 오프셋으로 재소비)** |
| --- | --- | --- |
| 대표 제품 | RabbitMQ classic/quorum queue, ActiveMQ, SQS | Kafka, Pulsar, RabbitMQ Streams |
| 핵심 모델 | 큐에 넣고, consumer가 ack하면 삭제 | append-only 로그에 기록하고, consumer가 자기 위치(offset)를 관리 |
| 주 사용처 | 작업 큐, 라우팅, 비동기 업무 처리 | 이벤트 파이프라인, 로그, 실시간 분석 |
| 재처리 | ack된 메시지는 다시 읽을 수 없음 | 보존 기간 안에서 과거 위치부터 다시 읽기 가능 |
| 강점 | 메시지 단위 ack·재전달, 유연한 라우팅, 작업 분배 | 높은 처리량, 여러 consumer의 독립 소비, 재처리 |

실무에서는 둘 중 하나만 정답인 경우보다, **업무 처리 큐는 RabbitMQ나 SQS**, **이벤트 파이프라인은 Kafka**처럼 역할을 분리하는 경우가 많습니다. 다만 경계는 흐려지는 중입니다. RabbitMQ는 로그형 Streams를, Kafka는 메시지 단위 ack를 쓰는 share group을 제공하므로, 면접에서는 제품 이름보다 "삭제형 큐가 필요한가, 보존형 로그가 필요한가"로 먼저 답합니다.

---

## Kafka와 RabbitMQ

### Apache Kafka

**Kafka** 는 분산 이벤트 스트리밍 플랫폼입니다. 토픽은 여러 파티션으로 나뉘고, 각 파티션은 순서가 보장되는 append-only log처럼 동작합니다.[^kafka-intro]

- **강점:** 높은 처리량, 파티션 기반 확장, 이벤트 재처리, 스트림 파이프라인
- **핵심 개념:** topic, partition, offset, consumer group
- **적합한 경우:** 로그 수집, CDC, 이벤트 버스, 실시간 분석, 데이터 파이프라인

Kafka를 설명할 때 중요한 포인트는 다음입니다.

- 같은 파티션 안에서는 순서가 보장됩니다.
- 일반적인 consumer group 안에서는 각 파티션이 한 consumer에 할당됩니다.[^kafka-intro] 그래서 파티션 수가 병렬성의 상한이 됩니다.
- 메시지를 읽은 뒤에도 보존 기간 동안 다시 읽을 수 있습니다.

Kafka의 `ISR`, `acks`, `offset commit`, `rebalance`, `lag` 같은 운영 꼬리질문은 [Kafka (Apache Kafka)](kafka.md) 문서에서 더 깊게 다룹니다.

### RabbitMQ

**RabbitMQ** 는 AMQP 0-9-1과 AMQP 1.0을 핵심 프로토콜로 지원하는 메시지 브로커로, 큐와 exchange를 이용해 메시지를 유연하게 라우팅하는 데 강합니다.[^rabbitmq-protocols]

- **강점:** 작업 큐 처리, 복잡한 라우팅, 상대적으로 쉬운 업무용 메시징
- **핵심 개념:** exchange, queue, binding, consumer acknowledgement, publisher confirm
- **적합한 경우:** 비동기 업무 처리, 이메일 발송, 주문 후속 작업, 백그라운드 잡

RabbitMQ를 설명할 때 중요한 포인트는 다음입니다.

- exchange가 메시지를 적절한 queue로 라우팅합니다.
- consumer acknowledgement와 publisher confirm을 통해 신뢰성을 높일 수 있습니다.[^rabbitmq-confirms][^rabbitmq-reliability]
- 기본 모델은 exactly-once가 아니라, 설정에 따라 at-most-once 또는 at-least-once에 가깝습니다.[^rabbitmq-reliability]
- **prefetch(`basic.qos`)** 로 consumer가 ack하지 않고 들고 있을 수 있는 메시지 수를 제한합니다.[^rabbitmq-prefetch] 너무 크면 한 consumer가 메시지를 몰아 받아 다른 consumer가 놀고, 너무 작으면 왕복 대기로 처리량이 떨어집니다.

큐 종류도 운영 판단에 들어갑니다.

- **Quorum queue:** Raft 합의로 복제되는 큐입니다. RabbitMQ 4.0에서 classic queue mirroring이 제거되었으므로, 복제가 필요한 고가용성 큐는 quorum queue가 기본 선택입니다.[^rabbitmq-quorum]
- **Stream:** append-only 로그로, 읽어도 메시지가 지워지지 않고 오프셋이나 시각 기준으로 다시 읽을 수 있습니다. 보존은 크기나 기간으로 정합니다.[^rabbitmq-streams] RabbitMQ 안에서 Kafka와 비슷한 재소비가 필요할 때 씁니다.

### Amazon SQS

**SQS** 는 서버를 운영하지 않는 관리형 큐로, AWS 환경에서 가장 먼저 검토하는 선택지입니다.[^sqs-types]

- **Standard queue:** 처리량 제한이 거의 없지만 at-least-once 전달에 순서는 최선 노력(best-effort)입니다. 중복과 순서 뒤바뀜을 consumer가 감당해야 합니다.
- **FIFO queue:** message group 안에서 순서를 보장하고, 중복 제거 ID로 재전송 중복을 걸러 냅니다. 대신 처리량 한도가 있습니다.
- **Visibility timeout:** consumer가 메시지를 받으면 일정 시간 다른 consumer에게 보이지 않게 숨깁니다. 그 시간 안에 삭제하지 않으면 다시 보이므로, 처리 시간보다 충분히 길게 잡아야 중복 처리가 줄어듭니다.
- **DLQ:** 정해진 횟수 이상 수신되고도 삭제되지 않은 메시지를 별도 큐로 옮겨, 계속 처리에 실패하는 메시지(poison message)가 큐를 막지 않게 합니다.

### Kafka와 RabbitMQ 비교

| **항목** | **Kafka** | **RabbitMQ** |
| --- | --- | --- |
| 핵심 성격 | 이벤트 스트리밍 플랫폼 | 메시지 브로커 |
| 저장 모델 | 파티션 로그 | 큐 |
| 재처리 | 보존 기간 동안 재소비 가능 | classic/quorum queue는 ack 후 삭제, Streams를 쓰면 재소비 가능 |
| 강점 | 높은 처리량, 이벤트 파이프라인 | 유연한 라우팅, 작업 큐 |
| 순서 보장 | 파티션 단위 | 큐/소비 패턴에 따라 달라짐 |
| 대표 사용처 | 로그, CDC, 분석, 이벤트 버스 | 업무 처리, 비동기 잡, 알림 |

선택 기준은 "누가 더 좋나"가 아니라 "무엇을 저장하고, 어떻게 소비할 것인가"입니다.

---

## 전달 보장과 운영 시 주의점

메시징 시스템 면접에서 자주 나오는 주제는 전달 보장입니다.

- **At-most-once:** 중복은 없지만 손실 가능성이 있습니다.
- **At-least-once:** 손실을 줄이지만 중복 가능성이 있습니다.
- **Exactly-once:** 특정 제품과 시나리오에서 제한적으로 구현할 수 있지만, 시스템 전체 수준에서 항상 쉽게 얻어지는 속성은 아닙니다.

운영에서는 다음을 같이 봐야 합니다.

- **중복 처리:** 컨슈머는 idempotency를 준비해야 합니다.
- **재시도와 DLQ:** 반복 실패 메시지를 어디로 보낼지 정해야 합니다.
- **적체와 백프레셔:** 소비 속도가 생산 속도를 못 따라가면 backlog(lag)가 쌓입니다. **백프레셔(Backpressure)** 는 이때 하류가 상류에 속도를 늦추라고 신호를 보내 흐름을 제어하는 장치입니다. RabbitMQ의 prefetch 한도와 메모리 기반 publisher flow control, Kafka consumer가 스스로 poll 속도를 조절하는 pull 모델이 예입니다.
- **순서 보장 범위:** 전역 순서는 어렵고, 보통 파티션이나 큐 단위 순서를 다룹니다.
- **관측성:** lag, unacked 메시지 수, 처리 시간, 실패율을 모니터링해야 합니다.

---

## 면접 포인트

- **메시징 시스템의 목적은 비동기화, 결합도 완화, 버퍼링입니다.**
- **분류 기준은 브로커 유무가 아니라 큐(소비 후 삭제)와 로그(보존 후 재소비)입니다.**
- **Kafka는 이벤트 로그와 스트리밍, RabbitMQ는 작업 큐와 라우팅에 강하다고 설명하되, RabbitMQ Streams와 Kafka share group으로 경계가 흐려졌다는 점도 알아 둡니다.**
- **RabbitMQ와 SQS Standard는 at-least-once를 기본으로 두고, 중복은 consumer 멱등성으로 흡수한다고 설명합니다.**
- **Kafka의 순서 보장은 토픽 전체가 아니라 파티션 단위입니다.**
- **실무에서는 전달 보장보다 idempotency, retry, DLQ 설계까지 함께 말해야 답변이 강해집니다.**

---

## 참고 자료

[^kafka-intro]: [Apache Kafka Docs, "Introduction"](https://kafka.apache.org/intro)
[^rabbitmq-reliability]: [RabbitMQ Docs, "Reliability Guide"](https://www.rabbitmq.com/docs/reliability)
[^rabbitmq-confirms]: [RabbitMQ Docs, "Consumer Acknowledgements and Publisher Confirms"](https://www.rabbitmq.com/docs/confirms)
[^rabbitmq-protocols]: [RabbitMQ Docs, "Which protocols does RabbitMQ support?"](https://www.rabbitmq.com/docs/protocols)
[^rabbitmq-prefetch]: [RabbitMQ Docs, "Consumer Prefetch"](https://www.rabbitmq.com/docs/consumer-prefetch)
[^rabbitmq-quorum]: [RabbitMQ Docs, "Quorum Queues"](https://www.rabbitmq.com/docs/quorum-queues)
[^rabbitmq-streams]: [RabbitMQ Docs, "Streams and Superstreams (Partitioned Streams)"](https://www.rabbitmq.com/docs/streams)
[^sqs-types]: [AWS Documentation, "Amazon SQS queue types"](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)
