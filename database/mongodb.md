---
title: MongoDB
description: MongoDB 면접 질문인 다중 문서 트랜잭션 비용, write concern 기본값, ESR 인덱스 규칙, 샤드 키 선택과 scatter-gather 쿼리를 예시와 함께 설명합니다.
parent: 데이터베이스
nav_order: 15
---

# MongoDB

## 목차

- [MongoDB란](#mongodb란)
- [MongoDB의 핵심 특징](#mongodb의-핵심-특징)
- [인덱스](#인덱스)
- [트랜잭션과 쓰기 보장](#트랜잭션과-쓰기-보장)
- [리플리카 셋 (Replica Set)](#리플리카-셋-replica-set)
- [샤딩](#샤딩)
- [MongoDB와 MySQL 비교](#mongodb와-mysql-비교)
- [한계와 주의점](#한계와-주의점)
- [적합한 사용 사례](#적합한-사용-사례)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## MongoDB란

**MongoDB** 는 문서 지향(document-oriented) 데이터베이스로, 데이터를 BSON 문서 형태로 저장합니다. 관계형 테이블 구조보다 애플리케이션 객체 구조에 더 가깝게 데이터를 다루기 쉽다는 점이 큰 특징입니다.

MongoDB를 설명할 때 핵심은 다음 두 가지입니다.

- **문서 중심 모델:** 한 문서 안에 관련 데이터를 함께 담는 방식이 자연스럽습니다.
- **분산 운영 친화성:** replica set과 sharding을 통해 고가용성과 수평 확장을 지원합니다.[^mongodb-replication][^mongodb-sharding]

이 문서는 **인덱스, 트랜잭션, 복제, 샤딩 같은 MongoDB의 동작과 운영**을 다룹니다. embed와 reference를 언제 고를지 같은 문서 경계 설계는 [NoSQL 데이터 모델링 (NoSQL Data Modeling)](nosql-data-modeling.md) 문서에서 더 자세히 다룹니다.

---

## MongoDB의 핵심 특징

- **유연한 스키마:** 컬렉션 내 문서 구조가 완전히 동일할 필요는 없습니다. 기본적으로는 DB가 스키마를 강제하지 않지만, 필요하면 `$jsonSchema` 검증 규칙을 컬렉션에 걸 수 있습니다.[^mongodb-validation]
- **문서 단위 모델링:** 자주 함께 조회되는 데이터를 embedding 형태로 한 문서에 묶는 설계가 잘 맞습니다.
- **단일 문서 원자성:** 한 문서 내부 변경은 원자적으로 처리됩니다.[^mongodb-read-isolation] 여러 문서에 걸친 변경은 다중 문서 트랜잭션으로 처리할 수 있습니다.[^mongodb-transactions]
- **다양한 읽기/쓰기 보장 조절:** read concern, write concern, read preference 조합에 따라 읽기 일관성과 가용성 특성이 달라집니다.[^mongodb-causal][^mongodb-read-isolation]
- **조인 지원:** MongoDB는 `$lookup`으로 컬렉션 간 조인을 지원합니다. 다만 조인 중심 모델에 최적화된 시스템으로 보기는 어렵습니다.[^mongodb-lookup]

MongoDB는 관계를 완전히 버리는 DB가 아니라, **관계를 자주 조인하기보다 문서 구조로 풀어낼 수 있는 문제에서 강한** DB입니다.

---

## 인덱스

MongoDB의 성능 질문은 대부분 인덱스에서 시작합니다. 인덱스가 B-Tree 기반이라는 점은 관계형 DB와 같고, 문서 모델 때문에 생기는 차이를 알아 두면 됩니다.

- **단일/복합 인덱스:** `{ userId: 1, createdAt: -1 }`처럼 여러 필드를 묶을 수 있고, 관계형 DB와 마찬가지로 필드 순서가 중요합니다.
- **ESR 규칙:** 복합 인덱스 필드는 **Equality(동등 조건) → Sort(정렬) → Range(범위 조건)** 순서로 두는 것이 기본 가이드입니다. 동등 조건을 앞에 두면 나머지 필드가 정렬된 상태로 남아 메모리 정렬을 피할 수 있습니다. 범위 조건이 결과를 크게 줄여 줄 만큼 선택적이면(very selective) Range를 Sort보다 앞에 두는 ERS도 고려합니다.[^mongodb-esr]
- **Multikey 인덱스:** 배열 필드에 인덱스를 만들면 배열 원소마다 인덱스 항목이 생깁니다. 태그 검색처럼 편리하지만, 배열이 크면 인덱스도 함께 커지고, 복합 multikey 인덱스에서는 한 문서당 배열 필드가 최대 하나만 허용됩니다.[^mongodb-multikey]
- **TTL 인덱스:** 날짜 필드를 기준으로 일정 시간이 지난 문서를 백그라운드에서 자동 삭제합니다. 세션, 인증 코드, 임시 로그에 자주 씁니다.[^mongodb-ttl]
- **실행 계획 확인:** `explain()` 결과에서 `COLLSCAN`(컬렉션 전체 스캔)이 보이면 인덱스를 타지 못한 것이고, `IXSCAN`이면 인덱스를 사용한 것입니다. 조회한 문서 수와 반환한 문서 수의 차이도 함께 봅니다.[^mongodb-explain]

인덱스는 쓰기 비용과 메모리를 늘리므로, 관계형 DB와 마찬가지로 **핵심 조회 패턴 위주로 최소한만** 두는 편이 좋습니다.

---

## 트랜잭션과 쓰기 보장

"MongoDB는 트랜잭션이 안 되나요?"에는 **"된다, 하지만 기본 도구는 아니다"** 로 답합니다.

- **다중 문서 ACID 트랜잭션:** replica set은 4.0, sharded cluster는 4.2부터 지원합니다.[^mongodb-transactions]
- **비용:** 공식 문서도 분산 트랜잭션은 단일 문서 쓰기보다 성능 비용이 크고, 좋은 스키마 설계를 대체하지 않는다고 설명합니다. 대부분은 관련 데이터를 한 문서에 embed해 단일 문서 원자성으로 해결하고, 트랜잭션은 계좌 이체처럼 여러 문서를 꼭 함께 바꿔야 하는 경우에 씁니다.[^mongodb-transactions]

쓰기 보장은 **write concern** 으로 정합니다.

- **`w: 1`:** primary에 반영되면 응답합니다. 빠르지만 failover 시 복제되지 않은 쓰기가 롤백될 수 있습니다.
- **`w: "majority"`:** 데이터를 가진 투표 노드의 과반에 반영된 뒤 응답합니다. failover 뒤에도 살아남는 쓰기입니다.

**"기본 설정이면 안전한가요?"** 배포 구성에 따라 다릅니다. 현재 MongoDB의 **암묵적 기본 write concern은 `w: "majority"`** 입니다. 단, arbiter가 있고 데이터를 가진 투표 노드 수가 투표 과반 이하이면(예: Primary-Secondary-Arbiter 구성) 기본값이 `w: 1`이 됩니다.[^mongodb-write-concern]

---

## 리플리카 셋 (Replica Set)

**리플리카 셋(Replica Set)** 은 같은 데이터를 유지하는 `mongod` 인스턴스 집합입니다.[^mongodb-replication]

- **Primary:** 기본 쓰기 노드
- **Secondary:** primary의 oplog를 복제하는 노드
- **Arbiter:** 데이터는 저장하지 않고 선거에만 참여하는 노드

리플리카 셋의 목적은 다음과 같습니다.

- **고가용성:** primary 장애 시 새로운 primary를 선출
- **읽기 분산:** secondary 읽기 전략 활용 가능
- **내구성 향상:** 다수 노드 복제를 통한 장애 대응

다만 secondary 읽기를 쓰면 다음을 알아야 합니다.

- replication lag가 있을 수 있습니다.
- read preference와 read concern 조합에 따라 최신성이 달라집니다.[^mongodb-read-isolation]

Arbiter는 비용을 아끼려고 넣는 경우가 많지만 대가가 있습니다. 공식 문서는 arbiter를 최대 1개만 두라고 권하고, 샤드를 PSA 구성으로 두면 데이터 노드 하나가 내려갔을 때 `majority` 쓰기를 완료할 수 없어 가용성을 잃을 수 있으며, arbiter가 있는 샤드에 걸친 다중 샤드 트랜잭션은 실패한다고 경고합니다.[^mongodb-arbiter] 가능하면 데이터를 가진 노드 3개로 구성하는 편이 안전합니다.

---

## 샤딩

**샤딩(Sharding)** 은 데이터를 여러 샤드에 분산 저장해 저장 용량과 처리량을 확장하는 구조입니다.[^mongodb-sharding]

MongoDB 샤딩 구성에서 자주 나오는 요소는 다음과 같습니다.

- **Shard:** 실제 데이터가 저장되는 replica set
- **Config Server:** 샤딩 메타데이터 저장
- **`mongos`:** 클라이언트 요청을 알맞은 샤드로 라우팅

샤딩의 핵심은 **샤드 키 선택**입니다.

- **고르게 분산되는가**
- **핵심 조회가 샤드 키를 활용하는가**
- **시간이 지나도 특정 샤드에만 쓰기가 몰리지 않는가**

샤드 키 방식은 크게 두 가지입니다.

- **Ranged:** 키 범위로 나눕니다. 범위 조회에 유리하지만, `createdAt`처럼 단조 증가하는 키는 쓰기가 마지막 샤드에 몰립니다.
- **Hashed:** 키의 해시값으로 나눕니다. 쓰기가 고르게 퍼지지만 범위 조회는 여러 샤드를 훑어야 합니다.

샤드 키를 포함하지 않는 쿼리는 `mongos`가 모든 샤드에 보내 결과를 모으는 **scatter-gather** 가 되므로, 샤드가 늘수록 느려집니다. 잘못된 샤드 키는 hot shard를 만들고, 결국 "샤딩했는데도 병목"이라는 상황을 만듭니다.

---

## MongoDB와 MySQL 비교

| **항목** | **MongoDB** | **MySQL** |
| --- | --- | --- |
| 데이터 모델 | 문서 지향 | 관계형 테이블 |
| 강점 | 유연한 모델, 문서 중심 설계, 수평 확장 | 조인, 정형 데이터, 성숙한 다중 테이블 트랜잭션 |
| 확장 방향 | 내장 샤딩 중심 수평 확장 | 읽기 복제본과 파티셔닝, 샤딩은 별도 설계 |
| 트랜잭션 | 단일 문서 원자성이 기본, 다중 문서 트랜잭션도 지원하지만 비용이 큼 | InnoDB 기반 다중 행·테이블 트랜잭션이 기본 |
| 일관성 모델 | write/read concern과 read preference로 조절 | 격리 수준과 복제 구성으로 조절 |
| 적합한 경우 | 반정형 데이터, 빠른 스키마 변화, 문서 중심 조회 | 관계형 무결성, 복잡한 조인, 금융/주문 |

두 시스템은 모두 배포 구성과 읽기/쓰기 보장 설정에 따라 일관성과 가용성의 균형을 다르게 가져갈 수 있습니다.[^mongodb-causal]

MongoDB를 설명할 때는 다음 흐름이 자연스럽습니다.

- 문서 모델과 수평 확장성이 강점
- 트랜잭션과 강한 쓰기 보장도 가능하지만 비용이 따름
- 조인과 다중 문서 트랜잭션이 많아질수록 문서 지향 모델의 장점은 줄어듦

---

## 한계와 주의점

- **스키마 관리:** 유연하다고 해서 무질서하게 두면 안 됩니다. 애플리케이션 검증과 함께 `$jsonSchema` 검증 규칙으로 최소한의 구조를 강제할 수 있습니다.[^mongodb-validation]
- **문서 크기와 중복:** embedding을 과하게 쓰면 문서가 비대해질 수 있습니다.
- **조인 남용:** `$lookup`은 가능하지만 과도하면 성능이 흔들릴 수 있습니다.[^mongodb-lookup]
- **read/write concern 이해:** 장애 상황에서 어떤 보장을 원하는지 명확해야 하고, arbiter 유무에 따라 기본값이 바뀐다는 점도 확인합니다.[^mongodb-write-concern]
- **샤드 키 설계:** `reshardCollection`으로 운영 중에 샤드 키를 바꿀 수는 있습니다. 다만 컬렉션 전체를 새 샤드 키 기준으로 다시 복사하므로 상당한 디스크 여유와 I/O·CPU 여유가 필요하고, 마지막 전환 시점에는 짧게 쓰기가 막힙니다.[^mongodb-reshard] 가능은 하지만 여전히 비싼 작업이라 처음 설계가 중요합니다.

---

## 적합한 사용 사례

- 콘텐츠, 프로필, 카탈로그처럼 문서 단위 조회가 자연스러운 도메인
- 로그, 이벤트, 반정형 데이터 저장
- 스키마 변화가 잦고 빠른 개발이 중요한 서비스
- 읽기/쓰기 확장을 유연하게 가져가야 하는 시스템

반대로 다음은 MySQL 같은 관계형 모델이 더 자연스러울 수 있습니다.

- 조인이 많고 데이터 무결성이 핵심인 시스템
- 다중 테이블 트랜잭션이 핵심 업무인 도메인

---

## 면접 포인트

- **스키마리스는 스키마가 없다는 뜻이 아니라, DB가 기본으로 강제하지 않는다는 뜻에 가깝습니다.**
- **복합 인덱스는 ESR(Equality → Sort → Range) 순서를 기본으로 설계하고, `explain()`에서 COLLSCAN 여부를 확인합니다.**
- **다중 문서 트랜잭션은 지원하지만 비용이 크므로, 먼저 문서 모델(단일 문서 원자성)로 풀고 트랜잭션은 예외로 씁니다.**
- **기본 write concern은 `majority`지만 arbiter 구성에서는 `w: 1`이 될 수 있으므로, 일관성은 replica set 구성과 read/write concern을 함께 설명합니다.**
- **샤드 키는 분산도, 쿼리 패턴, 단조 증가 여부로 고르고, 샤드 키 없는 쿼리는 scatter-gather가 된다는 점을 짚습니다.**

---

## 참고 자료

[^mongodb-replication]: [MongoDB Docs, "Replication"](https://www.mongodb.com/docs/manual/core/replication/)
[^mongodb-sharding]: [MongoDB Docs, "Sharding"](https://www.mongodb.com/docs/manual/sharding/)
[^mongodb-validation]: [MongoDB Docs, "Schema Validation"](https://www.mongodb.com/docs/manual/core/schema-validation/)
[^mongodb-transactions]: [MongoDB Docs, "Transactions"](https://www.mongodb.com/docs/manual/core/transactions/)
[^mongodb-esr]: [MongoDB Docs, "The ESR (Equality, Sort, Range) Guideline"](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/)
[^mongodb-multikey]: [MongoDB Docs, "Multikey Indexes"](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/)
[^mongodb-ttl]: [MongoDB Docs, "TTL Indexes"](https://www.mongodb.com/docs/manual/core/index-ttl/)
[^mongodb-explain]: [MongoDB Docs, "cursor.explain()"](https://www.mongodb.com/docs/manual/reference/method/cursor.explain/)
[^mongodb-write-concern]: [MongoDB Docs, "Write Concern"](https://www.mongodb.com/docs/manual/reference/write-concern/)
[^mongodb-arbiter]: [MongoDB Docs, "Replica Set Arbiter"](https://www.mongodb.com/docs/manual/core/replica-set-arbiter/)
[^mongodb-reshard]: [MongoDB Docs, "Reshard a Collection"](https://www.mongodb.com/docs/manual/core/sharding-reshard-a-collection/)
[^mongodb-causal]: [MongoDB Docs, "Causal Consistency and Read and Write Concerns"](https://www.mongodb.com/docs/manual/core/causal-consistency-read-write-concerns/)
[^mongodb-read-isolation]: [MongoDB Docs, "Read Isolation, Consistency, and Recency"](https://www.mongodb.com/docs/manual/core/read-isolation-consistency-recency/)
[^mongodb-lookup]: [MongoDB Docs, "$lookup (aggregation stage)"](https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/)
