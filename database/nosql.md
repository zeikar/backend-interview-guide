---
title: NoSQL 데이터베이스 (NoSQL Databases)
description: 문서형, 키-값, 컬럼 패밀리, 그래프 DB의 차이와 LSM-tree가 쓰기에 강한 이유, RDBMS 대신 NoSQL을 고르는 기준을 NoSQL 면접 질문에 맞춰 비교합니다.
parent: 데이터베이스
nav_order: 13
---

# NoSQL 데이터베이스 (NoSQL Databases)

## 목차

- [NoSQL이란](#nosql이란)
- [왜 NoSQL이 등장했는가](#왜-nosql이-등장했는가)
- [주요 유형](#주요-유형)
- [RDBMS와의 차이](#rdbms와의-차이)
- [CAP과 일관성 모델](#cap과-일관성-모델)
- [NoSQL을 선택할 때 보는 기준](#nosql을-선택할-때-보는-기준)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## NoSQL이란

**NoSQL** 은 관계형 데이터베이스가 아닌 다양한 데이터 모델을 사용하는 데이터베이스 계열을 묶어 부르는 표현입니다. 보통 문서형, 키-값형, 컬럼 패밀리형, 그래프형 데이터베이스가 여기에 들어갑니다.

이 문서는 **저장소 선택과 제품 특성 관점**에서 NoSQL을 설명합니다.

시스템 설계 면접에서 "왜 이 서비스에 NoSQL을 선택하는가"라는 의사결정 흐름은 [데이터베이스 설계 (Database Design)](../system-design/database-design.md) 문서에서 다룹니다.

중요한 점은 NoSQL이 하나의 제품이나 하나의 일관성 모델을 뜻하지 않는다는 것입니다.

- 어떤 제품은 eventual consistency를 기본으로 합니다.
- 어떤 제품은 강한 일관성 옵션을 제공합니다.[^dynamodb-consistency]
- 어떤 제품은 다중 문서 트랜잭션도 지원합니다.[^mongodb-read-isolation]

따라서 NoSQL은 제품별 데이터 모델과 보장 수준을 기준으로 설명합니다.

---

## 왜 NoSQL이 등장했는가

NoSQL이 주목받은 배경은 다음과 같습니다.

- **대규모 분산 환경 대응**
- **유연한 데이터 모델 필요**
- **수평 확장 요구**
- **특정 접근 패턴에 특화된 저장소 필요**

예를 들어:

- 세션 저장은 키-값 저장소가 자연스럽습니다.
- 소셜 그래프는 그래프 DB가 더 적합합니다.
- 로그 이벤트 저장은 문서형이나 컬럼 계열이 더 잘 맞을 수 있습니다.

---

## 주요 유형

### 문서형 데이터베이스

- **예시:** MongoDB, CouchDB
- **특징:** JSON/BSON 같은 문서 단위 저장
- **적합한 경우:** 프로필, 카탈로그, 콘텐츠, 반정형 데이터

### 키-값 데이터베이스

- **예시:** Redis, DynamoDB
- **특징:** 키를 통해 빠르게 값을 조회
- **적합한 경우:** 캐시, 세션, 간단한 상태 저장

### 컬럼 패밀리형 데이터베이스

- **예시:** Cassandra, HBase
- **특징:** 대규모 분산 저장과 쓰기 처리에 강한 경우가 많음
- **적합한 경우:** 로그, 시계열, 대용량 이벤트 데이터

**"왜 쓰기에 강한가요?"** 저장 구조 덕분입니다. 이 계열은 보통 **LSM-tree** 방식을 씁니다. 쓰기는 commit log에 순차로 추가하고 메모리의 memtable에 반영하면 끝나며, memtable이 차면 불변 파일(SSTable)로 내려 씁니다. 디스크의 제자리 갱신이 없으니 쓰기가 빠릅니다.[^cassandra-storage]

- **대가:** 같은 키의 여러 버전이 여러 SSTable에 흩어지므로 읽을 때 여러 파일을 봐야 하고(읽기 증폭), 이를 정리하는 **compaction** 이 데이터를 반복해서 다시 써 디스크 I/O를 씁니다.
- **B-Tree와의 대비:** B-Tree는 페이지를 제자리에서 갱신해 읽기가 예측 가능하지만 랜덤 쓰기가 많습니다. 그래서 쓰기 위주 워크로드는 LSM-tree, 읽기와 범위 조회 위주는 B-Tree가 유리한 경우가 많습니다.
- **키 설계:** Cassandra에서는 **파티션 키** 가 데이터를 어느 노드에 둘지 정하고, **클러스터링 키** 가 파티션 안의 정렬 순서를 정합니다. 쿼리는 파티션 키를 알고 들어오는 형태로 설계해야 합니다.

### 그래프 데이터베이스

- **예시:** Neo4j
- **특징:** 노드와 엣지 중심 모델
- **적합한 경우:** 추천, 소셜 관계, 경로 탐색

---

## RDBMS와의 차이

| **항목** | **RDBMS** | **NoSQL** |
| --- | --- | --- |
| 데이터 모델 | 테이블과 스키마 중심 | 제품별로 다양 |
| 강점 | 조인, 무결성, 트랜잭션 | 확장성, 유연성, 특정 패턴 최적화 |
| 스케일링 | 전통적으로 수직 확장 중심 | 수평 확장 친화적인 경우가 많음 |
| 스키마 | 엄격한 편 | 유연한 편 |
| 적합한 경우 | 정형 데이터와 강한 무결성 | 대규모 분산, 반정형 데이터, 특화된 접근 패턴 |

함께 기억할 점은 다음과 같습니다.

- RDBMS도 샤딩과 복제로 수평 확장이 가능합니다.
- NoSQL도 제품에 따라 트랜잭션과 강한 일관성을 지원합니다.
- 저장소 선택은 유행보다 데이터 구조와 접근 패턴이 기준이 됩니다.

---

## CAP과 일관성 모델

CAP 이론은 네트워크 파티션이 발생했을 때 일관성과 가용성 중 무엇을 우선할지 생각하는 틀입니다. 파티션이 없는 평상시에도 **지연 시간과 일관성** 사이의 선택이 있다는 점까지 넓힌 것이 PACELC입니다. CAP 이론 자체는 [분산 시스템 (Distributed Systems)](../system-design/distributed-systems.md#cap-이론) 문서에서 다룹니다.

다만 NoSQL 전체를 하나의 CAP 성향으로 묶을 수는 없습니다.

- DynamoDB는 기본적으로 eventually consistent read를 사용하고, 테이블과 LSI에서는 strongly consistent read도 고를 수 있습니다. GSI와 Streams 읽기는 항상 eventual입니다.[^dynamodb-consistency]
- MongoDB도 read concern, write concern, read preference 조합에 따라 읽기/쓰기 보장 특성이 달라집니다.[^mongodb-read-isolation]

그래서 NoSQL을 설명할 때는 보통 다음 흐름으로 정리합니다.

- **NoSQL 제품은 분산 환경을 전제로 설계된 경우가 많습니다.**
- **일관성 모델은 제품마다 다릅니다.**
- **워크로드와 장애 허용 범위에 맞춰 선택해야 합니다.**

---

## NoSQL을 선택할 때 보는 기준

- **데이터 모델이 관계형인가, 문서형인가**
- **조인이 핵심인가**
- **수평 확장이 얼마나 중요한가**
- **일관성을 어디까지 요구하는가**
- **접근 패턴이 단순 키 조회인지, 복잡한 관계 탐색인지**

선택 예시는 대략 이렇습니다.

- **RDBMS가 유리한 경우:** 주문, 결제, 회계, ERP
- **NoSQL이 유리한 경우:** 세션, 로그, 피드, 콘텐츠, 추천, 고속 캐시

정답은 "NoSQL이 더 최신이라서"가 아니라, **문제 구조에 저장소가 맞는가**입니다.

---

## 면접 포인트

- **NoSQL은 하나의 제품이 아니라 여러 데이터 모델 계열의 묶음입니다.**
- **제품별 일관성 모델과 트랜잭션 지원 범위가 다르므로, 같은 제품 안에서도 설정과 인덱스 종류에 따라 보장이 달라진다는 점까지 설명합니다.**
- **컬럼 패밀리형이 쓰기에 강한 이유는 LSM-tree의 순차 쓰기이며, 대가는 읽기 증폭과 compaction 비용입니다.**
- **RDBMS와 NoSQL은 대체 관계보다 문제 유형에 따라 역할이 갈리는 경우가 많습니다.**
- **답변에서는 데이터 모델, 스케일링, 일관성, 대표 사용 사례를 같이 묶어 설명하는 편이 좋습니다.**

---

## 참고 자료

[^dynamodb-consistency]: [AWS Docs, "DynamoDB read consistency"](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html)
[^cassandra-storage]: [Apache Cassandra Docs, "Storage Engine"](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html)
[^mongodb-read-isolation]: [MongoDB Docs, "Read Isolation, Consistency, and Recency"](https://www.mongodb.com/docs/manual/core/read-isolation-consistency-recency/)
