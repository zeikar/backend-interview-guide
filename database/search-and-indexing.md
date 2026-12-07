---
title: 검색과 인덱싱 (Search and Indexing)
description: 검색과 인덱싱의 차이, 인덱스 설계, 검색 품질을 좌우하는 핵심 포인트를 정리했습니다.
parent: 데이터베이스
nav_order: 3
---

# 검색과 인덱싱 (Search and Indexing)

## 목차

- [검색과 인덱싱을 왜 같이 묻는가](#검색과-인덱싱을-왜-같이-묻는가)
- [검색과 인덱싱은 같은 것이 아니다](#검색과-인덱싱은-같은-것이-아니다)
- [RDBMS 인덱스로 잘 되는 것](#rdbms-인덱스로-잘-되는-것)
- [검색 엔진 도입 전 DB 내장 검색](#검색-엔진-도입-전-db-내장-검색)
- [검색 엔진이 필요한 순간](#검색-엔진이-필요한-순간)
- [역색인 (Inverted Index)](#역색인-inverted-index)
- [Elasticsearch와 OpenSearch를 어떻게 설명할까](#elasticsearch와-opensearch를-어떻게-설명할까)
- [동기화 전략과 지연 허용](#동기화-전략과-지연-허용)
- [Reindex가 왜 운영 작업인가](#reindex가-왜-운영-작업인가)
- [운영 시 자주 보는 문제](#운영-시-자주-보는-문제)
- [트레이드오프](#트레이드오프)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 검색과 인덱싱을 왜 같이 묻는가

백엔드 면접에서 이 주제는  
"인덱스를 걸면 검색이 빨라진다"로 끝나지 않습니다.

보통 다음 질문으로 이어집니다.

- SQL 인덱스로 어디까지 버틸 수 있는가
- 전문 검색은 왜 별도 엔진을 쓰는가
- 원본 데이터와 검색 인덱스를 어떻게 동기화할 것인가
- reindex 중 서비스 영향은 어떻게 줄일 것인가

즉, 핵심은  
**조회 최적화와 검색 시스템을 같은 문제로 보지 않고 역할을 나눌 수 있는가**입니다.

이 문서는 **데이터베이스 구현·운영 관점**에서 설명합니다.  
검색 시스템 전체를 어떻게 설계할지(색인 파이프라인, 랭킹, 확장 판단)는 [검색 시스템 설계 예시 (Search System Design Example)](../system-design/search-system-design.md)와 [데이터베이스 설계 (Database Design)](../system-design/database-design.md) 문서에서 다룹니다.

---

## 검색과 인덱싱은 같은 것이 아니다

둘은 겹치는 부분이 있어도 중심 목적이 다릅니다.

| **항목** | **RDBMS 인덱스** | **검색 엔진 인덱스** |
| --- | --- | --- |
| 주 목적 | 조건 조회와 정렬 최적화 | 텍스트 검색과 관련도 기반 조회 |
| 대표 질의 | `id`, `status`, `created_at`, join key | 키워드 검색, 형태소 분석, 부분 일치 |
| 기준 | 정확한 조건과 실행 계획 | 토큰화, inverted index, relevance |
| 원본 데이터 | 보통 같은 DB에 존재 | 별도 검색 인덱스로 복제되는 경우가 많음 |

"검색도 결국 인덱스"라고 뭉개지 말고,  
**트랜잭션 원본 저장소와 검색용 읽기 모델은 역할이 다르다**고 구분합니다.

---

## RDBMS 인덱스로 잘 되는 것

RDBMS 인덱스는 다음 문제에 매우 강합니다.

- PK/FK 기반 조회
- 상태값과 시간 범위 필터
- 정렬과 페이지네이션
- 조인 키 기반 탐색
- prefix가 명확한 조건 검색

예를 들어 다음은 관계형 DB 인덱스로 자연스럽게 해결할 수 있습니다.

- `user_id` 별 주문 목록
- `created_at` 기준 최신순 조회
- `status = 'PAID'` 조건 필터
- `tenant_id + created_at` 조합 조회

즉, **정확한 조건과 안정적인 조회 패턴**은 먼저 RDBMS 인덱스로 풀어보는 편이 자연스럽습니다.

관련 기본기는 [RDBMS와 SQL](sql-and-rdbms.md), [데이터베이스 최적화](optimization.md) 문서와 연결됩니다.

---

## 검색 엔진 도입 전 DB 내장 검색

"`LIKE '%키워드%'`가 느린데 바로 Elasticsearch를 붙여야 하나요?"는 이 주제에서 가장 흔한 꼬리질문입니다. B-Tree는 앞부분이 고정된 패턴만 탈 수 있어 중간 일치 검색은 전체 스캔이 되지만, 별도 검색 엔진 전에 DB 안에서 쓸 수 있는 선택지가 있습니다.

| **기능** | **동작** | **한계** |
| --- | --- | --- |
| PostgreSQL `tsvector` + GIN | 문서를 토큰으로 분해해 역색인을 만들고 `@@` 연산자로 검색, `ts_rank`로 간단한 순위 계산[^pg-fts] | 한국어 형태소 분석기는 기본 제공되지 않아 확장 설치가 필요하고, 관련도 튜닝 폭이 좁음 |
| PostgreSQL `pg_trgm` + GIN/GiST | 문자열을 3글자 단위(trigram)로 쪼개 색인, 앞이 고정되지 않은 `LIKE '%foo%'`와 유사도 검색 가속[^pg-trgm] | 검색어에서 trigram을 뽑을 수 없을 만큼 짧으면 인덱스 효과가 거의 없고, 인덱스 크기가 큼 |
| MySQL `FULLTEXT` + ngram parser | 공백이 없는 CJK 텍스트를 n글자(기본 2글자) 단위로 잘라 전문 검색[^mysql-ngram] | 형태소 단위가 아니라 노이즈가 많고, 동의어·오타 보정 같은 검색 품질 기능이 없음 |

판단 기준은 다음과 같습니다.

- **데이터가 크지 않고 검색 품질 요구가 단순하면:** DB 내장 검색으로 시작합니다. 원본과 같은 트랜잭션 안에서 색인되므로 동기화 문제가 없습니다.
- **형태소 분석, 동의어, 오타 보정, facet, 랭킹 튜닝이 필요하거나 검색 트래픽이 원본 DB를 압박하면:** 별도 검색 엔진을 검토합니다.

---

## 검색 엔진이 필요한 순간

다음 요구가 강해지면 검색 엔진을 별도로 검토할 수 있습니다.

- 본문 텍스트 전문 검색
- 부분 일치와 prefix 검색
- 형태소 분석
- relevance ranking
- facet/filter 조합
- typo tolerance, synonym, autocomplete

예를 들어 상품 검색에서:

- 제목과 설명 전체를 검색
- "맥북 충전기" 같은 다중 키워드 처리
- 카테고리, 가격, 브랜드 facet 조합
- 인기순/관련도순 정렬

이런 요구는 단순 B-Tree 인덱스나 DB 내장 검색만으로는 한계가 빨리 옵니다. 최근에는 임베딩 벡터로 의미가 비슷한 문서를 찾는 벡터 검색(kNN)을 키워드 검색과 섞는 하이브리드 검색도 같은 맥락에서 나옵니다.

즉, 검색 엔진은 "조회가 느릴 때"보다  
**텍스트 검색 요구 자체가 관계형 인덱스 모델과 다를 때** 자연스럽습니다.

---

## 역색인 (Inverted Index)

검색 엔진을 설명할 때 가장 기본이 되는 개념이 **역색인(Inverted Index)** 입니다. 정렬된 용어 사전(dictionary)과, 용어마다 그 용어가 등장한 문서 ID 목록(posting list)으로 구성됩니다.[^elastic-inverted]

단순하게 말하면:

- 문서를 그대로 순서대로 저장하는 것이 아니라
- 어떤 단어가 어떤 문서에 등장했는지 역으로 기록

예를 들어:

- `apple` -> 문서 3, 10, 21
- `charger` -> 문서 10, 11

이 구조를 기반으로:

- 키워드 검색
- Boolean query
- scoring
- highlight

같은 기능이 자연스럽게 붙습니다.

면접에서는 구현 세부까지 파지 않아도 되지만,  
**관계형 인덱스는 정렬된 키 탐색에 강하고, 검색 엔진은 토큰 기반 역색인에 강하다**는 정도는 구분할 줄 아는 편이 좋습니다.

---

## Elasticsearch와 OpenSearch를 어떻게 설명할까

실무에서는 보통 `Elasticsearch` 또는 `OpenSearch`를 예로 듭니다.[^opensearch] OpenSearch는 Elastic의 라이선스 변경 이후 Apache 2.0으로 갈라져 나온 포크이고,[^opensearch-faq] Elastic도 이후 AGPL을 선택지로 추가했습니다.[^elastic-agpl] 핵심 개념은 같으므로 면접에서는 다음 정도로 설명하면 충분합니다.

- 문서를 색인하고 검색하는 분산 검색 엔진
- inverted index 기반
- shard/replica 개념을 가짐
- 검색 전용 읽기 모델로 자주 사용

제품 기능을 나열하기보다  
**원본 데이터베이스를 대체하는 것이 아니라 검색용 보조 저장소로 많이 둔다**고 설명합니다.

---

## 동기화 전략과 지연 허용

검색 시스템의 가장 큰 운영 포인트는  
원본 DB와 검색 인덱스를 어떻게 맞출 것인가입니다.

대표 전략은 다음과 같습니다.

| **전략** | **장점** | **주의점** |
| --- | --- | --- |
| 애플리케이션 동시 쓰기 | 구현이 단순해 보임 | 실패 시 정합성 어긋남 |
| Outbox + 비동기 색인 | 정합성 경계가 명확함 | 반영 지연을 감수해야 함 |
| CDC 기반 색인 | 원본 변경 추적이 명확함 | 파이프라인 운영 복잡도 증가 |
| 배치 재색인 | 단순하고 안전한 초기 적재 | 실시간성 부족 |

여기서 중요한 질문은 다음입니다.

- 검색 결과가 몇 초 늦어도 되는가
- 쓰기 성공과 검색 반영을 강하게 묶어야 하는가
- 일부 지연이나 누락을 어떻게 탐지할 것인가

동기식으로 색인해도 바로 검색되지 않을 수 있다는 점도 알아 둡니다. Elasticsearch는 색인된 문서를 주기적인 **refresh**(기본 1초) 이후에 검색 가능하게 만드는 near real-time 구조라서, "쓰기 성공 직후 검색 결과에 안 보인다"는 현상이 정상 동작입니다.[^elastic-nrt]

즉, 검색 시스템은 결국  
**eventual consistency를 어디까지 허용할 수 있는가**의 문제와 연결됩니다.

분산 파이프라인과 멱등성은 [분산 데이터 처리 (Distributed Data Processing)](../data-platform/distributed-data-processing.md) 문서와 같이 보면 좋습니다.

---

## Reindex가 왜 운영 작업인가

색인 스키마나 분석기를 바꾸면 보통 **reindex** 가 필요합니다.[^elastic-reindex]

이 작업이 운영 작업인 이유는 다음과 같습니다.

- 데이터 양이 많으면 오래 걸림
- 인덱스 생성 중 CPU와 I/O를 많이 씀
- 검색 결과 품질이 바뀔 수 있음
- cutover 시점에 alias 전환이나 읽기 경로 전환이 필요함

실무에서는 보통 다음 흐름이 자연스럽습니다.

1. 새 인덱스 생성
2. 새 매핑과 분석기 적용
3. 배치 또는 스트림으로 재색인
4. 검증 후 alias 전환
5. 구 인덱스 정리

즉, reindex는 단순 maintenance가 아니라  
**새 읽기 모델을 병렬로 만들고 전환하는 배포 작업**에 가깝습니다.

---

## 운영 시 자주 보는 문제

- 검색 인덱스가 원본 DB보다 늦게 반영됨
- shard를 너무 잘게 나눠 오버헤드가 커짐
- 분석기 설정이 기대와 달라 검색 품질이 흔들림
- reindex 중 클러스터 리소스가 부족해짐
- 검색 엔진을 원본 데이터 저장소처럼 사용하려다 정합성 경계가 흐려짐
- 검색 정확도 문제와 성능 문제를 같은 문제로 취급

---

## 트레이드오프

| **선택** | **장점** | **주의점** |
| --- | --- | --- |
| RDBMS 인덱스로 최대한 해결 | 구조 단순, 정합성 강함 | 전문 검색 기능 한계 |
| 검색 엔진 별도 운영 | 검색 품질과 확장성 향상 | 동기화와 운영 복잡도 증가 |
| 실시간 색인 강화 | 빠른 검색 반영 | 쓰기 경로 복잡도 증가 |
| 배치 중심 색인 | 단순하고 안정적 | 최신성 저하 |

"Elasticsearch를 붙입니다"로 끝내지 말고  
**왜 원본 저장소와 검색 저장소를 분리하는지, 그 대가로 어떤 정합성과 운영 비용을 감수하는지**를 같이 설명합니다.

---

## 면접 포인트

- **RDBMS 인덱스와 검색 엔진은 비슷해 보여도 중심 목적이 다릅니다.**
- **별도 검색 엔진 전에 `pg_trgm`, `tsvector`, MySQL ngram 같은 DB 내장 검색으로 버틸 수 있는지 먼저 봅니다.**
- **형태소 분석, relevance, facet 요구가 강하면 별도 검색 엔진을 원본의 읽기 모델로 둡니다.**
- **동기화 전략은 refresh 지연을 포함한 eventual consistency와 실패 복구를 같이 설명합니다.**
- **reindex는 새 인덱스를 만들고 alias로 전환하는 배포 작업처럼 다룹니다.**

---

## 참고 자료

[^pg-fts]: [PostgreSQL Docs, "Full Text Search"](https://www.postgresql.org/docs/current/textsearch.html)
[^pg-trgm]: [PostgreSQL Docs, "pg_trgm"](https://www.postgresql.org/docs/current/pgtrgm.html)
[^mysql-ngram]: [MySQL 8.4 Reference Manual, "ngram Full-Text Parser"](https://dev.mysql.com/doc/refman/8.4/en/fulltext-search-ngram.html)
[^elastic-inverted]: [Elastic Docs, "How full-text search works"](https://www.elastic.co/docs/solutions/search/full-text/how-full-text-works)
[^opensearch]: [OpenSearch Docs, "Search"](https://docs.opensearch.org/latest/search-plugins/searching-data/)
[^opensearch-faq]: [OpenSearch, "FAQ"](https://opensearch.org/faq/)
[^elastic-agpl]: [Elastic Blog, "Elasticsearch Is Open Source. Again!"](https://www.elastic.co/blog/elasticsearch-is-open-source-again)
[^elastic-nrt]: [Elastic Docs, "Near real-time search"](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search)
[^elastic-reindex]: [Elastic Docs, "Reindex documents"](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-reindex)
