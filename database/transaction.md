---
title: 데이터베이스 트랜잭션과 일관성 (Database Transactions and Consistency)
description: ACID, Lost Update와 Write Skew, Repeatable Read와 Serializable의 엔진별 차이, 2PC와 Saga 비교까지 트랜잭션 격리 수준 면접 질문을 다룹니다.
parent: 데이터베이스
nav_order: 9
---

# 데이터베이스 트랜잭션과 일관성 (Database Transactions and Consistency)

## 목차

- [트랜잭션이란](#트랜잭션이란)
- [ACID](#acid)
- [격리 수준](#격리-수준)
  - [이상 현상](#이상-현상)
  - [Repeatable Read와 Serializable의 차이](#repeatable-read와-serializable의-차이)
- [락과 MVCC](#락과-mvcc)
- [분산 트랜잭션](#분산-트랜잭션)
  - [2단계 커밋](#2단계-커밋)
  - [Saga 패턴](#saga-패턴)
- [최종적 일관성](#최종적-일관성)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 트랜잭션이란

**트랜잭션(Transaction)** 은 데이터베이스에서 하나의 논리적 작업 단위를 안전하게 처리하기 위한 실행 범위입니다. 계좌 이체, 주문 생성, 재고 차감처럼 여러 단계가 모두 성공하거나 모두 실패해야 하는 작업을 묶는 데 사용합니다.

이 문서는 **데이터베이스와 저장소 관점에서 일관성과 트랜잭션을 어떻게 보장할지**를 설명합니다.

서비스 전체에서 어떤 일관성 모델을 선택할지, CAP과 분산 ID 같은 시스템 설계 판단은 [분산 시스템 (Distributed Systems)](../system-design/distributed-systems.md) 문서에서 다룹니다.

예를 들어 계좌 이체는 다음 두 작업이 함께 보장돼야 합니다.

1. A 계좌 잔액 차감
2. B 계좌 잔액 증가

중간에 하나만 반영되면 데이터가 깨지므로, 이런 작업은 트랜잭션 경계 안에서 처리해야 합니다.

---

## ACID

트랜잭션의 핵심 속성은 보통 **ACID** 로 설명합니다.

- **Atomicity:** 모두 성공하거나 모두 실패해야 합니다.
- **Consistency:** 트랜잭션 전후로 데이터 무결성 규칙이 유지돼야 합니다.
- **Isolation:** 동시에 실행되는 트랜잭션이 서로의 중간 상태를 함부로 보지 않아야 합니다.
- **Durability:** 커밋된 결과는 장애가 나도 유지돼야 합니다.

면접에서는 ACID를 **원자성은 rollback**, **격리성은 락/MVCC**, **지속성은 WAL/redo log 같은 복구 메커니즘**과 연결해서 설명합니다. 지속성은 커밋 시 로그를 디스크에 fsync하는 비용과 맞바꾸는 것이라, PostgreSQL `synchronous_commit`이나 MySQL `innodb_flush_log_at_trx_commit`처럼 일부 내구성을 낮춰 처리량을 얻는 설정도 있다는 점까지 말하면 좋습니다.

---

## 격리 수준

격리 수준은 동시에 실행되는 트랜잭션 간 간섭을 어느 정도 허용할지 정하는 정책입니다. 관계형 데이터베이스는 보통 네 가지 수준을 제공합니다.[^postgres-iso][^mysql-iso]

| **격리 수준** | **Dirty Read** | **Non-Repeatable Read** | **Phantom Read** | **특징** |
| --- | --- | --- | --- | --- |
| Read Uncommitted | 가능 | 가능 | 가능 | 거의 사용하지 않음 |
| Read Committed | 방지 | 가능 | 가능 | PostgreSQL, Oracle, SQL Server 기본값 |
| Repeatable Read | 방지 | 방지 | 표준상 가능 (PostgreSQL은 방지) | MySQL InnoDB 기본값 |
| Serializable | 방지 | 방지 | 방지 | 가장 안전하지만 비용 큼 |

격리 수준은 높을수록 안전하지만, 락 경합과 대기 시간이 늘어날 수 있습니다.  
그래서 항상 최고 수준을 쓰는 것이 정답은 아닙니다.

PostgreSQL은 Read Uncommitted를 요청해도 Read Committed처럼 동작하므로, 실제로는 세 가지 수준만 구현돼 있습니다.[^postgres-iso]

### 이상 현상

표에 나온 세 가지는 읽기 쪽 현상입니다.

- **Dirty Read:** 다른 트랜잭션이 아직 커밋하지 않은 값을 읽는 현상
- **Non-Repeatable Read:** 같은 행을 다시 읽었는데 값이 달라진 현상
- **Phantom Read:** 같은 조건으로 다시 조회했는데 새 행이 나타나거나 사라진 현상

실무 버그는 쓰기 쪽 현상에서 더 자주 나옵니다. 표에는 없지만 격리 수준 차이를 설명하려면 꼭 필요합니다.

- **Lost Update (갱신 유실):** 두 트랜잭션이 같은 값을 읽고 각자 계산해 쓰면, 나중 쓰기가 앞의 쓰기를 덮습니다. 재고 10을 둘이 읽고 각각 9로 쓰면 하나가 사라지는 경우입니다.
- **Write Skew (쓰기 왜곡):** 두 트랜잭션이 **같은 조건을 읽고 서로 다른 행을 고쳐** 불변식이 깨지는 현상입니다. "당직 의사가 최소 1명"인 규칙에서 2명이 동시에 "다른 사람이 있으니 빠져도 된다"고 읽고 각자 자기 행을 수정하면 0명이 됩니다. 서로 다른 행을 쓰므로 행 락 충돌이 일어나지 않습니다.

### Repeatable Read와 Serializable의 차이

Repeatable Read는 엔진마다 구현이 달라서, 차이를 엔진별로 설명해야 정확합니다.[^postgres-iso][^mysql-consistent-read]

| **현상** | **PostgreSQL RR (스냅샷 격리)** | **MySQL InnoDB RR** | **Serializable** |
| --- | --- | --- | --- |
| Phantom Read | 방지 (스냅샷 고정) | 일반 `SELECT`는 스냅샷으로, locking read는 next-key lock으로 방지 | 방지 |
| Lost Update | 같은 행을 먼저 바꾼 트랜잭션이 커밋하면 serialization failure로 실패 | 일반 `SELECT` 후 `UPDATE`하면 발생 가능 (`UPDATE`는 최신 커밋본 기준으로 동작) | 방지 |
| Write Skew | 발생 가능 | 일반 `SELECT` 기반이면 발생 가능 | 방지 |

- **PostgreSQL Serializable**은 SSI(Serializable Snapshot Isolation)로 읽기-쓰기 의존성을 추적해, 직렬 순서로 설명할 수 없는 조합이면 한쪽을 `could not serialize access` 오류로 롤백합니다. 락 대기가 늘기보다 **재시도가 필요한 실패가 늘어나는** 방식입니다.
- **InnoDB Serializable**은 autocommit이 꺼진 명시적 트랜잭션 안에서 일반 `SELECT`를 공유 락 읽기로 바꿔 락으로 막습니다.[^mysql-iso]

**"RR과 Serializable은 무엇이 다른가요?"** RR은 일관된 스냅샷 읽기를 보장하지만, 읽은 조건을 근거로 서로 다른 행을 쓰는 **충돌(write skew)은 감지하지 못합니다.** 그래서 여러 행에 걸친 불변식은 Serializable이나 명시적 락(`SELECT ... FOR UPDATE`, 제약 조건)으로 지켜야 합니다. Serializable을 쓰면 애플리케이션이 serialization failure를 재시도하도록 만들어야 합니다.

---

## 락과 MVCC

트랜잭션 격리성은 주로 **락(Lock)** 과 **MVCC(Multi-Version Concurrency Control)** 로 구현됩니다.

- **락 기반 제어:** 특정 row나 범위를 잠가 충돌을 막습니다.
- **MVCC:** 같은 데이터의 여러 버전을 유지해 읽기와 쓰기 충돌을 줄입니다.

PostgreSQL과 MySQL InnoDB 모두 MVCC를 기본으로 쓰고 쓰기 충돌에는 행 락을 함께 사용합니다. 차이는 이전 버전을 PostgreSQL은 테이블(heap)에, InnoDB는 undo log에 둔다는 저장 방식입니다. 자세한 비교는 [PostgreSQL / MySQL](postgresql-mysql.md) 문서에서 다룹니다.

실제 면접에서는 여기서 바로 `SELECT ... FOR UPDATE`, 낙관적 잠금, 데드락, `UNIQUE` 제약 기반 중복 방지 같은 꼬리질문으로 이어지는 경우가 많습니다. 이 구현 관점은 [데이터베이스 동시성 제어와 락 (Concurrency Control and Locking)](concurrency-control-and-locking.md) 문서에서 다룹니다.

중요한 포인트는 다음입니다.

- **격리 수준은 DBMS마다 구현 방식이 조금씩 다릅니다.**
- **같은 Repeatable Read라도 DB마다 phantom과 갱신 충돌 처리 방식이 다릅니다.**
- **성능 문제처럼 보이지만 실제 원인은 락 경합인 경우가 많습니다.**

---

## 분산 트랜잭션

단일 데이터베이스 안에서는 트랜잭션이 비교적 단순하지만, 여러 서비스나 여러 저장소에 걸치면 난이도가 크게 올라갑니다.

대표 예시는 다음과 같습니다.

- 주문 서비스는 주문을 생성
- 결제 서비스는 결제를 승인
- 재고 서비스는 수량을 차감

이 세 단계를 모두 하나의 글로벌 트랜잭션처럼 다루고 싶지만, 네트워크 장애와 서비스 장애 때문에 단일 DB처럼 처리하기 어렵습니다.

### 2단계 커밋

**2단계 커밋(2PC)** 은 참여자들이 먼저 커밋 가능 여부를 확인한 뒤, 모두 준비되면 실제 커밋하는 방식입니다.

- **장점:** 강한 원자성을 제공할 수 있습니다.
- **단점:** 참여자는 prepare 이후 coordinator의 결정을 받을 때까지 락을 쥔 채 기다립니다. 이때 coordinator가 죽으면 결과를 모르는 in-doubt 트랜잭션이 락을 계속 잡고 있어 블로킹이 생깁니다.

DB 간 2PC는 XA 표준이나 PostgreSQL `PREPARE TRANSACTION`으로 구현할 수 있습니다. 다만 참여자 모두가 같은 프로토콜을 지원해야 하고, 외부 결제 API나 메시지 브로커처럼 지원하지 않는 자원이 끼면 쓸 수 없습니다. 그래서 마이크로서비스에서는 2PC를 적극적으로 쓰지 않는 경우가 많습니다.

### Saga 패턴

**Saga** 는 큰 트랜잭션을 여러 개의 로컬 트랜잭션으로 나누고, 중간 실패 시 보상 작업을 수행하는 방식입니다.

예를 들어:

1. 주문 생성
2. 결제 승인
3. 재고 차감
4. 배송 생성

3단계에서 실패하면, 2단계 결제를 취소하고 1단계 주문 상태를 실패로 되돌리는 식으로 보상합니다.[^saga]

Saga를 조율하는 방식은 두 가지입니다.

| **방식** | **동작** | **장점** | **단점** |
| --- | --- | --- | --- |
| 코레오그래피 (Choreography) | 각 서비스가 이벤트를 듣고 다음 단계를 스스로 수행 | 중앙 조정자가 없어 결합이 낮음 | 단계가 늘면 전체 흐름 추적과 디버깅이 어려움 |
| 오케스트레이션 (Orchestration) | 오케스트레이터가 각 단계를 명령하고 상태를 관리 | 흐름이 한곳에 모여 이해·모니터링이 쉬움 | 오케스트레이터에 로직이 몰리고 운영 대상이 하나 늘어남 |

Saga에서 면접관이 이어서 묻는 지점은 다음 세 가지입니다.

- **격리가 없다:** 각 단계가 바로 커밋되므로 다른 요청이 중간 상태를 볼 수 있습니다. 주문을 `PENDING` 상태로 두고 확정 전에는 노출하지 않는 식으로 의미적 락(semantic lock)을 걸어 대응합니다.
- **보상도 실패할 수 있다:** 결제 취소 API가 실패하면 재시도해야 하므로 보상 작업은 멱등해야 하고, 재시도가 계속 실패하면 수동 처리 큐로 넘깁니다.
- **단계 전파는 안정적이어야 한다:** 로컬 커밋과 이벤트 발행을 함께 보장하려면 Outbox 패턴을 씁니다. 이 구현은 [분산 데이터 처리 (Distributed Data Processing)](../data-platform/distributed-data-processing.md), 재시도와 멱등 키 설계는 [멱등성과 재시도 (Idempotency and Retry)](../system-design/idempotency-and-retry.md) 문서에서 다룹니다.

| **항목** | **2단계 커밋** | **Saga** |
| --- | --- | --- |
| 일관성 | 강한 일관성 지향 | 최종적 일관성 지향 |
| 장점 | 원자성 설명이 직관적 | 확장성과 장애 대응에 유리 |
| 단점 | 블로킹과 성능 부담 | 보상 로직 설계가 복잡 |
| 적합한 경우 | 강한 일관성이 절대적인 내부 시스템 | 마이크로서비스, 비동기 워크플로 |

---

## 최종적 일관성

**최종적 일관성(Eventual Consistency)** 은 어떤 시점에는 데이터가 잠시 다를 수 있지만, 시간이 지나면 일관된 상태로 수렴하는 모델입니다.

이 모델은 다음 상황에서 자주 등장합니다.

- 비동기 복제
- 이벤트 기반 아키텍처
- CQRS
- 분산 캐시 갱신

핵심은 "일관성이 약하다"가 아니라 **즉시 일관성을 포기하고 가용성과 확장성을 얻는 설계**라는 점입니다.

이때 애플리케이션은 다음을 준비해야 합니다.

- 재시도 가능성
- 중복 이벤트 처리
- idempotency 보장
- 사용자에게 상태가 전파 중임을 드러내는 UX

---

## 면접 포인트

- **트랜잭션은 ACID 속성만 외우는 문제가 아니라, 어떤 경계를 하나의 작업으로 볼지 정하는 문제입니다.**
- **격리 수준은 높을수록 안전하지만 성능 비용이 커질 수 있습니다.**
- **Repeatable Read는 write skew를 막지 못하므로, 여러 행에 걸친 불변식은 Serializable이나 명시적 락으로 지켜야 합니다.**
- **Lost Update는 locking read, 조건부 `UPDATE`, 낙관적 잠금 중 하나로 막습니다.**
- **분산 환경에서는 2PC보다 Saga와 최종적 일관성을 선택하는 경우가 많고, Saga는 격리 부재와 보상 실패까지 설계해야 합니다.**
- **실무 관점에서는 락 경합, 타임아웃, 재시도, 중복 처리까지 함께 설명합니다.**

---

## 참고 자료

[^postgres-iso]: [PostgreSQL Docs, "Transaction Isolation"](https://www.postgresql.org/docs/current/transaction-iso.html)
[^mysql-iso]: [MySQL 8.4 Reference Manual, "Transaction Isolation Levels"](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)
[^mysql-consistent-read]: [MySQL 8.4 Reference Manual, "Consistent Nonlocking Reads"](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html)
[^saga]: [microservices.io, "Pattern: Saga"](https://microservices.io/patterns/data/saga.html)
