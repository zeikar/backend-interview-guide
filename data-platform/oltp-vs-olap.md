---
title: OLTP와 OLAP 차이 (OLTP vs OLAP)
description: OLTP와 OLAP의 뜻과 차이를 비교표와 SQL 예시로 정리하고, 면접에서 이어지는 row store와 column store, 스타 스키마, warehouse와 lakehouse까지 다룹니다.
parent: 데이터 플랫폼
nav_order: 1
redirect_from:
  - /database/oltp-vs-olap/
---

# OLTP와 OLAP 차이 (OLTP vs OLAP)

## 목차

- [OLTP와 OLAP을 왜 묻는가](#oltp와-olap을-왜-묻는가)
- [OLTP란](#oltp란)
  - [OLTP 예시](#oltp-예시)
- [OLAP이란](#olap이란)
  - [OLAP 예시](#olap-예시)
- [OLTP와 OLAP 차이](#oltp와-olap-차이)
- [Row Store와 Column Store](#row-store와-column-store)
- [별도 OLAP 시스템 전에 쓸 수 있는 선택지](#별도-olap-시스템-전에-쓸-수-있는-선택지)
- [Data Warehouse, Data Lake, Lakehouse](#data-warehouse-data-lake-lakehouse)
  - [분석용 스키마: 스타 스키마](#분석용-스키마-스타-스키마)
- [ETL과 ELT](#etl과-elt)
- [분석 시스템으로 데이터를 넘기는 방식](#분석-시스템으로-데이터를-넘기는-방식)
- [Druid 같은 실시간 OLAP 저장소는 어디에 맞는가](#druid-같은-실시간-olap-저장소는-어디에-맞는가)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## OLTP와 OLAP을 왜 묻는가

**OLTP**는 주문이나 결제처럼 서비스의 상태를 바꾸는 짧은 트랜잭션을 처리하고, **OLAP**은 그렇게 쌓인 데이터를 대량으로 읽어 집계하고 분석합니다. 같은 주문 데이터라도 "이 주문을 결제 완료로 바꾼다"는 OLTP, "이번 달 카테고리별 매출을 구한다"는 OLAP입니다.

많은 백엔드 면접에서 "서비스 DB와 분석 DB를 왜 분리하느냐"가 꼬리질문으로 이어집니다.

이때 핵심은 **트랜잭션 처리와 분석 질의는 요구사항이 다르다**는 점을 설명하는 것입니다.

이 문서는 **데이터베이스를 어떤 질의 패턴과 저장 구조로 운영할지**를 설명합니다. 서비스 DB의 변경을 분석 시스템으로 옮기는 CDC와 Outbox는 [분산 데이터 처리 (Distributed Data Processing)](distributed-data-processing.md), 대용량 배치 처리 엔진은 [하둡 생태계 (Hadoop Ecosystem)](hadoop-ecosystem.md), 실시간 집계 파이프라인은 [스트림 처리 (Stream Processing)](stream-processing.md) 문서에서 다룹니다.

---

## OLTP란

**OLTP(Online Transaction Processing)** 는 서비스의 실시간 트랜잭션 처리에 최적화된 시스템을 말합니다.

대표 특징은 다음과 같습니다.

- 짧고 빈번한 요청
- row 단위 읽기/쓰기
- 강한 정합성과 트랜잭션이 중요
- 지연 시간이 짧아야 함

OLTP 시스템은 다음 기준으로 설명합니다.

- **핵심 목표:** 정확한 상태 전이와 낮은 지연
- **잘 맞는 질의:** PK lookup, 짧은 range query, 소수 row 수정
- **주의점:** 무거운 집계와 전체 스캔을 같이 얹으면 본업 트랜잭션이 흔들릴 수 있음

OLTP는 **비즈니스 상태를 안전하게 바꾸는 시스템**이라고 설명합니다.

### OLTP 예시

회원 가입, 주문 생성, 결제 승인, 재고 차감이 대표적입니다. 주문 한 건은 다음처럼 소수의 row만 읽고 바꿉니다.

```sql
BEGIN;

-- 재고가 남아 있을 때만 차감한다. 변경된 row가 0개면 애플리케이션이 품절로 보고 ROLLBACK한다
UPDATE inventory
SET quantity = quantity - 1
WHERE product_id = 42 AND quantity >= 1;

INSERT INTO orders (user_id, product_id, amount, status)
VALUES (1001, 42, 29000, 'CREATED');

COMMIT;
```

재고 차감과 주문 생성이 함께 성공하거나 함께 취소되어야 하므로 트랜잭션이 중요합니다.

---

## OLAP이란

**OLAP(Online Analytical Processing)** 는 대규모 데이터를 읽고 집계하며 분석하는 시스템을 말합니다.

대표 특징은 다음과 같습니다.

- 많은 row를 읽는 질의
- 집계, group by, scan 중심
- 지연보다 분석 효율과 대량 처리량이 중요
- 실시간 트랜잭션보다 리포팅과 의사결정 지원이 중심

OLAP을 설명할 때 중요한 포인트는 다음과 같습니다.

- **핵심 목표:** 대량 데이터에 대한 효율적인 읽기와 집계
- **잘 맞는 질의:** 집계, scan, filter, group by, drill-down
- **주의점:** OLTP처럼 자주 갱신되는 세밀한 트랜잭션 시스템과는 요구가 다름

OLAP은 **운영 트랜잭션을 처리하기 위한 DB**가 아니라 **분석과 리포팅을 위한 데이터 시스템**입니다.

### OLAP 예시

일/주/월 매출 분석, 사용자 행동 로그 집계, 코호트·리텐션 같은 대시보드용 다차원 분석, 추천/ML용 feature 집계가 대표적입니다. 카테고리별 월 매출은 다음처럼 1년 치 주문을 읽어 월·카테고리별 합계로 줄입니다.

```sql
SELECT d.month, p.category, SUM(f.amount) AS revenue
FROM fact_orders f
JOIN dim_date d ON f.date_key = d.date_key
JOIN dim_product p ON f.product_key = p.product_key
WHERE d.year = 2026
GROUP BY d.month, p.category
ORDER BY d.month, revenue DESC;
```

읽는 row는 많지만 필요한 컬럼은 몇 개뿐이라, 뒤에서 다루는 column store가 유리합니다. `fact_`와 `dim_` 테이블은 [스타 스키마](#분석용-스키마-스타-스키마)에서 설명합니다.

---

## OLTP와 OLAP 차이

| **항목** | **OLTP** | **OLAP** |
| --- | --- | --- |
| 주 목적 | 실시간 업무 처리 | 대규모 분석과 집계 |
| 대표 질의 | 짧은 lookup, insert, update | scan, join, aggregation |
| 데이터 범위 | 소수 row 중심 | 많은 row를 한 번에 읽음 |
| 중요 지표 | 낮은 지연, 정합성, 동시성 | 집계 성능, 대량 읽기 효율 |
| 저장 방식 | row 중심이 자연스러움 | columnar가 유리한 경우가 많음 |
| 예시 | 주문, 결제, 계정 | 대시보드, 리포트, 행동 분석 |

면접에서는 **왜 같은 DB에 다 넣으면 충돌이 생기는지**까지 말합니다.

예를 들어:

- OLTP는 짧은 요청과 락 경합에 민감함
- OLAP은 많은 데이터를 읽고 집계하므로 I/O와 CPU를 크게 씀
- 둘을 같은 시스템에 억지로 얹으면 핵심 서비스 트랜잭션이 흔들릴 수 있음

---

## Row Store와 Column Store

OLTP와 OLAP의 차이는 저장 구조와 연결해 설명합니다.

| **항목** | **Row Store** | **Column Store** |
| --- | --- | --- |
| 저장 단위 | 한 row의 컬럼들이 함께 저장 | 같은 컬럼 값들이 함께 저장 |
| 잘 맞는 경우 | 소수 row 조회, update | 집계, scan, 압축 |
| 장점 | 개별 row 읽기/쓰기 효율 | 필요한 컬럼만 읽기 쉬움, 압축 효율 |
| 주의점 | 대량 집계에서 비효율적일 수 있음 | 잦은 row 단위 갱신에는 불리할 수 있음 |

이 비교를 너무 기계적으로 외울 필요는 없지만, 다음 정도는 설명할 수 있으면 좋습니다.

- **OLTP:** 주문 한 건, 회원 한 명을 빠르게 읽고 수정하는 게 중요
- **OLAP:** 수백만 건에서 `country`, `date`, `revenue` 같은 일부 컬럼만 읽어 집계하는 게 중요

그래서 OLAP 계열에서는 columnar 저장이 자주 등장합니다.

---

## 별도 OLAP 시스템 전에 쓸 수 있는 선택지

"분석 쿼리를 read replica에서 돌리면 안 되나요?"라는 꼬리질문에는 단계별로 답합니다.

| **선택지** | **장점** | **한계** |
| --- | --- | --- |
| Read replica에서 분석 | 추가 시스템 없이 primary 부하를 분리 | 여전히 row store라 대량 집계가 느리고, 긴 쿼리가 복제 지연이나 복제 충돌을 일으킬 수 있음 |
| Materialized view / 요약 테이블 | 자주 보는 집계를 미리 계산해 빠르게 조회 | 갱신 주기만큼 데이터가 늦고, 질의 패턴이 바뀌면 다시 만들어야 함 |
| HTAP (TiDB, MySQL HeatWave 등) | 한 시스템에서 트랜잭션과 분석을 함께 처리 | 제품 의존이 크고, 분석 자원 격리 방식을 따로 이해해야 함 |
| 별도 warehouse / OLAP 저장소 | column store와 분산 처리로 대량 분석에 최적 | 데이터 이동 파이프라인과 지연, 운영 비용이 생김 |

대시보드 몇 개 수준이면 replica나 요약 테이블로 충분하고, 분석 요구가 다양해지고 데이터가 커질수록 별도 OLAP 시스템으로 넘어가는 흐름으로 설명하면 자연스럽습니다.

---

## Data Warehouse, Data Lake, Lakehouse

분석 시스템을 말할 때 자주 같이 붙는 개념입니다.

| **개념** | **핵심 아이디어** | **면접에서의 설명 포인트** |
| --- | --- | --- |
| Data Warehouse | 정제된 분석용 저장소 | 스키마와 SQL 분석 중심 |
| Data Lake | 다양한 원천 데이터를 원본 가깝게 저장 | 유연하지만 관리 규율이 중요 |
| Lakehouse | lake 유연성과 warehouse 관리성을 결합 | 파일 기반 분석 + 테이블 포맷(Apache Iceberg, Delta Lake, Apache Hudi)으로 스키마·트랜잭션 관리 |

이 셋은 **데이터를 얼마나 정제해서 저장하고, 어떤 질의 모델로 읽을 것인가**의 차이로 설명합니다.

예를 들어:

- **Warehouse:** 정리된 분석 테이블에 SQL 질의
- **Lake:** 원본 이벤트와 중간 산출물을 넓게 저장
- **Lakehouse:** object storage의 Parquet 파일 위에 Iceberg 같은 테이블 포맷을 얹어 스키마 진화, 스냅샷 기반 시점 조회(time travel), 격리된 커밋을 제공[^iceberg]

### 분석용 스키마: 스타 스키마

"분석용 테이블은 어떻게 설계하나요?"에는 **차원 모델링(Dimensional Modeling)** 으로 답합니다.

- **사실 테이블 (Fact Table):** 주문 금액, 수량처럼 측정값과 각 차원의 키를 담는 큰 테이블
- **차원 테이블 (Dimension Table):** 날짜, 상품, 고객, 지역처럼 분석 기준이 되는 속성을 담는 테이블

사실 테이블을 가운데 두고 차원 테이블이 둘러싼 모양이라 **스타 스키마(Star Schema)** 라고 부릅니다. 차원 테이블을 다시 정규화해 쪼개면 **스노우플레이크 스키마(Snowflake Schema)** 가 됩니다.

- **스타 스키마:** 조인이 단순하고 집계 쿼리가 빠르지만, 차원 테이블에 중복이 생깁니다.
- **스노우플레이크 스키마:** 중복이 줄지만 조인이 늘어납니다.

OLTP가 정규화로 쓰기 이상을 막는 데 집중한다면, OLAP은 **읽기와 집계를 쉽게 하려고 의도적으로 비정규화**한다는 대비로 설명하면 좋습니다.

---

## ETL과 ELT

분석 시스템으로 데이터를 옮길 때는 보통 ETL과 ELT가 같이 나옵니다.

| **방식** | **순서** | **잘 맞는 경우** |
| --- | --- | --- |
| ETL | Extract → Transform → Load | 적재 전에 데이터 정제가 많이 필요할 때 |
| ELT | Extract → Load → Transform | 저장소/웨어하우스 안에서 변환을 유연하게 하고 싶을 때 |

면접에서는 다음처럼 설명합니다.

- **ETL:** 적재 전에 품질과 스키마를 강하게 통제
- **ELT:** 먼저 적재한 뒤 분석 플랫폼에서 유연하게 변환

워크로드와 조직의 데이터 운영 방식에 따라 둘 다 가능합니다.

---

## 분석 시스템으로 데이터를 넘기는 방식

서비스 DB에서 분석 시스템으로 데이터를 보내는 방식은 보통 다음과 같습니다.

- 배치 export
- CDC(Change Data Capture)
- 이벤트 스트림 적재
- 애플리케이션 단의 outbox 기반 전파

핵심은 OLTP 시스템이 본업을 망치지 않도록 분석용 읽기와 집계를 분리하는 것입니다.

보통 다음 구조가 많이 나옵니다.

1. 서비스 DB에서 변경 발생
2. CDC 또는 이벤트로 추출
3. warehouse / lake / 실시간 분석 저장소로 적재
4. BI, 대시보드, 모델 학습, 리포팅에서 사용

이 흐름은 [분산 데이터 처리 (Distributed Data Processing)](distributed-data-processing.md) 문서와 직접 연결됩니다.

옮기는 방식과 함께 **정산처럼 약간 늦어도 되는 데이터인지, 실시간 대시보드처럼 freshness가 중요한지**도 말합니다.

---

## Druid 같은 실시간 OLAP 저장소는 어디에 맞는가

**Druid** 같은 시스템은 OLAP 안에서도 **낮은 지연의 집계와 slice-and-dice 분석**에 초점을 둔 실시간 분석 저장소로 설명할 수 있습니다.[^druid-overview]

Druid는 이벤트 로그를 실시간에 가깝게 적재하고, 대시보드 질의를 빠르게 처리하며, 사전 집계나 columnar 구조를 활용해 응답 시간을 낮춥니다.

면접에서는 Druid를 깊게 몰라도 다음 정도면 충분합니다.

- **OLTP 대체재는 아님**
- **전통적인 warehouse와도 결이 다를 수 있음**
- **실시간에 가까운 OLAP 서빙 계층의 예시**

같은 범주의 예로 ClickHouse,[^clickhouse] Apache Pinot도 자주 언급됩니다. 이들을 **OLAP 스펙트럼 안에서 실시간 분석에 더 치우친 예시** 정도로 이해하면 충분합니다.

---

## 면접 포인트

- **OLTP와 OLAP은 목적, 질의 패턴, 저장 구조가 다르므로 분리해서 설명하는 편이 좋습니다.**
- **OLTP는 정확한 상태 전이와 낮은 지연, OLAP은 대량 읽기와 집계 효율이 핵심입니다.**
- **row store와 column store 차이를 연결하면 답변 깊이가 좋아집니다.**
- **warehouse, lake, lakehouse는 제품명이 아니라 데이터 관리 방식의 차이로 설명하는 편이 좋습니다.**
- **분석용 스키마는 사실/차원 테이블로 나눈 스타 스키마가 기본이며, 읽기를 위해 의도적으로 비정규화합니다.**
- **분석 시스템으로 데이터를 넘길 때는 CDC, 이벤트, 배치 적재 같은 경로와 freshness 요구를 함께 설명합니다.**
- **Druid 같은 시스템은 실시간 OLAP 예시로만 짚고, OLTP와 혼동하지 않는 것이 중요합니다.**

---

## 참고 자료

[^druid-overview]: [Apache Druid, "Apache Druid"](https://druid.apache.org/)
[^iceberg]: [Apache Iceberg, "Apache Iceberg"](https://iceberg.apache.org/)
[^clickhouse]: [ClickHouse Docs, "What is ClickHouse?"](https://clickhouse.com/docs/intro)
