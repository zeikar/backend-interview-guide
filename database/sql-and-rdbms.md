---
title: RDBMS와 SQL (RDBMS and SQL)
description: SQL 면접 질문에 자주 나오는 논리적 실행 순서, WHERE와 HAVING 차이, LEFT JOIN 조건 위치, 조인 알고리즘, 2NF부터 BCNF까지 정규형을 예시로 설명합니다.
parent: 데이터베이스
nav_order: 6
---

# RDBMS와 SQL (RDBMS and SQL)

## 목차

- [RDBMS와 SQL이란](#rdbms와-sql이란)
- [관계형 모델이 잘 맞는 경우](#관계형-모델이-잘-맞는-경우)
- [SQL 실행 흐름 개요](#sql-실행-흐름-개요)
  - [논리적 실행 순서](#논리적-실행-순서)
- [JOIN 종류](#join-종류)
- [조인 알고리즘과 인덱스](#조인-알고리즘과-인덱스)
- [정규화와 정규형](#정규화와-정규형)
- [운영 포인트](#운영-포인트)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## RDBMS와 SQL이란

**RDBMS(Relational Database Management System)** 는 테이블, 행, 열, 관계를 기반으로 데이터를 저장하고 관리하는 데이터베이스 시스템입니다.

**SQL(Structured Query Language)** 은 이 관계형 데이터를 정의하고, 조회하고, 변경하고, 제어하는 표준 언어입니다.

이 문서는 **데이터베이스 구현·운영 관점에서 관계형 모델과 SQL을 어떻게 이해하고 활용할지**를 설명합니다.

시스템 설계 관점에서 어떤 저장소를 선택할지, 왜 RDBMS 또는 NoSQL을 고를지 같은 판단은 [데이터베이스 설계 (Database Design)](../system-design/database-design.md) 문서에서 다룹니다.

면접에서는 보통 다음 질문이 같이 나옵니다.

- "관계형 모델이 왜 여전히 중요한가요?"
- "조인은 강력한데 왜 비싸질 수 있나요?"
- "SQL은 어떤 순서로 처리되나요?"
- "`LEFT JOIN`과 `INNER JOIN`은 결과가 어떻게 다른가요?"
- "정규형은 무엇이고 어디까지 지켜야 하나요?"

핵심은 **정형 데이터와 조회 패턴을 어떻게 다룰지 설명할 수 있는가**입니다.

---

## 관계형 모델이 잘 맞는 경우

관계형 모델의 강점은 **무결성, 관계 표현력, ad-hoc query** 에 있습니다.

다음처럼 엔티티 간 관계가 분명한 업무에 특히 잘 맞습니다.

- 주문과 주문 항목
- 결제와 정산
- 사용자와 권한
- 재고와 창고

| **관점** | **RDBMS의 강점** | **주의점** |
| --- | --- | --- |
| 무결성 | PK, FK, UNIQUE, CHECK로 제약을 강하게 표현 가능 | 제약이 많을수록 쓰기 경로가 복잡해질 수 있음 |
| 질의 유연성 | SQL로 다양한 조건 조회와 집계를 수행 가능 | 복잡한 질의는 비용 예측이 어려울 수 있음 |
| 트랜잭션 | 여러 테이블 변경을 하나의 작업으로 묶기 좋음 | 분산 쓰기 확장은 더 복잡함 |
| 도구 생태계 | 실행 계획, 백업, 모니터링, 관리 도구가 성숙함 | 운영 편의성이 높아도 성능 문제는 직접 봐야 함 |

관계형 모델이 특히 잘 맞는 경우는 다음과 같습니다.

- 여러 엔티티를 함께 읽고 써야 함
- 중복보다 무결성이 더 중요함
- 정렬, 집계, 필터, 조인이 자주 필요함
- 데이터 구조가 비교적 명확하고 장기적으로 유지됨

반대로 다음 조건이 강하면 다른 저장소도 후보가 될 수 있습니다.

- 문서 구조가 자주 바뀜
- 단순 key-value 조회가 대부분임
- 대규모 분산 쓰기와 수평 확장이 더 중요함

관련 선택 기준은 [NoSQL 데이터베이스 (NoSQL Databases)](nosql.md), [데이터베이스 설계 (Database Design)](../system-design/database-design.md) 문서에서 다룹니다.

---

## SQL 실행 흐름 개요

SQL은 선언형 언어라서, 개발자는 "무엇을 원한다"를 적고 실제 실행 방법은 옵티마이저가 선택합니다.

개략적인 흐름은 다음과 같습니다.

1. **파싱:** 문법이 맞는지 확인하고 SQL을 내부 표현으로 변환합니다.
2. **분석/검증:** 테이블, 컬럼, 타입, 권한이 유효한지 확인합니다.
3. **최적화:** 통계를 바탕으로 어떤 인덱스, 어떤 조인 순서와 알고리즘을 쓸지 고릅니다.
4. **실행:** 스캔, 필터, 조인, 정렬, 집계 같은 연산자를 실제로 수행합니다.

면접에서는 내부 구현까지 내려갈 필요는 없고, 다음 세 가지를 분명히 말하면 됩니다.

- SQL은 선언형이라 실행 계획을 DB가 정합니다.
- 같은 SQL도 데이터 분포와 인덱스에 따라 다른 계획이 나올 수 있습니다.
- 느린 쿼리는 문법보다 실행 계획을 봐야 합니다.

### 논리적 실행 순서

SQL은 작성 순서와 **논리적 처리 순서**가 다릅니다. 신입 면접에서 자주 나오는 질문입니다.

| **순서** | **절** | **하는 일** |
| --- | --- | --- |
| 1 | `FROM`, `JOIN` | 대상 테이블을 정하고 조인해 행 집합을 만든다 |
| 2 | `WHERE` | 행 단위로 필터링한다 |
| 3 | `GROUP BY` | 그룹을 만든다 |
| 4 | `HAVING` | 그룹 단위로 필터링한다 |
| 5 | `SELECT` | 출력 컬럼과 별칭, 계산식을 만든다 |
| 6 | `DISTINCT` | 중복을 제거한다 |
| 7 | `ORDER BY` | 정렬한다 |
| 8 | `LIMIT` / `OFFSET` | 필요한 행만 잘라 낸다 |

이 순서로 다음 꼬리질문에 답할 수 있습니다.

- **`WHERE`에서 `SELECT` 별칭을 못 쓰는 이유:** `WHERE`가 `SELECT`보다 먼저 처리되기 때문입니다. 반대로 `ORDER BY`는 `SELECT` 뒤라 별칭을 쓸 수 있습니다. 일부 DB는 `GROUP BY`, `HAVING`에서 별칭을 허용하는 확장을 제공하지만 표준 동작은 아닙니다.
- **`WHERE`와 `HAVING`의 차이:** `WHERE`는 그룹을 만들기 전 행을, `HAVING`은 집계 결과를 거릅니다. 집계와 무관한 조건은 `WHERE`에 두어야 그룹을 만들 행 자체가 줄어듭니다.

이 순서는 **결과의 의미**를 정의할 뿐입니다. 옵티마이저는 결과가 같다면 조건을 조인 전에 밀어 넣거나, 인덱스 순서를 이용해 정렬을 생략하는 식으로 실제 실행 순서를 바꿉니다.

---

## JOIN 종류

조인은 "어떤 행을 결과에 남기느냐"로 구분합니다.

| **종류** | **결과** | **자주 쓰는 경우** |
| --- | --- | --- |
| `INNER JOIN` | 양쪽 모두 매칭되는 행만 | 주문과 주문 항목처럼 반드시 짝이 있는 관계 |
| `LEFT OUTER JOIN` | 왼쪽은 전부, 오른쪽은 매칭될 때만 (없으면 NULL) | 주문이 없는 사용자까지 포함한 목록 |
| `RIGHT OUTER JOIN` | LEFT의 반대 | 보통 테이블 순서를 바꿔 LEFT로 씀 |
| `FULL OUTER JOIN` | 양쪽 모두, 매칭 안 되면 NULL | 두 데이터 소스 대사(reconciliation). MySQL은 지원하지 않아 `UNION`으로 흉내 냄 |
| `CROSS JOIN` | 모든 조합 (카테시안 곱) | 날짜 × 상품처럼 조합 테이블 생성 |
| Self Join | 같은 테이블끼리 조인 | 조직도의 상사-부하 관계 |

`LEFT JOIN`에서 조건을 `ON`에 두느냐 `WHERE`에 두느냐에 따라 결과가 달라집니다. 실무 버그로 자주 나오는 꼬리질문입니다.

```sql
-- 모든 사용자를 남기고, 결제 완료 주문만 붙인다 (주문 없는 사용자도 결과에 남음)
SELECT u.id, o.id
FROM users u
LEFT JOIN orders o ON o.user_id = u.id AND o.status = 'PAID';

-- 조인 후 WHERE로 거르므로 o.status가 NULL인 행이 빠져 사실상 INNER JOIN이 된다
SELECT u.id, o.id
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
WHERE o.status = 'PAID';
```

존재 여부만 필요할 때는 조인 후 `DISTINCT`로 중복을 지우기보다 `EXISTS`를 쓰는 편이 의도가 분명하고, 옵티마이저도 세미 조인(semi-join)으로 처리하기 쉽습니다.

---

## 조인 알고리즘과 인덱스

어떤 행을 남길지가 JOIN 종류라면, **어떻게 매칭할지**는 옵티마이저가 고르는 조인 알고리즘입니다.

| **알고리즘** | **동작** | **잘 맞는 경우** | **주의점** |
| --- | --- | --- | --- |
| Nested Loop Join | 바깥 집합의 행마다 안쪽에서 매칭을 찾음[^mysql-join] | 바깥 집합이 작고 안쪽 조인 키에 인덱스가 있을 때 | 바깥 집합이 커지면 반복 탐색 비용이 폭증 |
| Hash Join | 한쪽으로 해시 테이블을 만들고 다른 쪽을 읽으며 매칭 | 인덱스 없는 큰 집합 간 동등 조인 | 메모리 부족 시 디스크로 넘침(spill) |
| Merge Join | 양쪽을 조인 키 순서로 정렬한 뒤 병합 | 이미 정렬돼 있거나 인덱스 순서를 쓸 수 있을 때 | 정렬 비용이 추가되면 이점이 줄어듦 |

PostgreSQL은 세 알고리즘을 모두 비용 기반으로 고르고, MySQL은 nested loop를 기본으로 하되 인덱스를 쓸 수 없는 조인에는 hash join을 사용합니다.[^mysql-hash-join]

인덱스는 조인과 필터링 모두에 중요합니다.[^postgres-indexes]

- 조인 키(보통 FK 컬럼)에 인덱스가 있어야 Nested Loop Join이 효율적입니다. PostgreSQL은 FK를 만들어도 참조하는 쪽 컬럼에 인덱스를 자동으로 만들지 않으므로 직접 만들어야 합니다.
- `WHERE`, `ORDER BY`, `GROUP BY` 패턴에 맞는 인덱스가 필요합니다.
- 복합 인덱스 컬럼 순서, 커버링 인덱스, 느린 쿼리 진단 흐름과 튜닝 체크리스트는 [데이터베이스 최적화 (Database Optimization)](optimization.md)에서 다룹니다.

---

## 정규화와 정규형

**정규화(Normalization)** 는 함수 종속(functional dependency)을 기준으로 테이블을 나눠, 같은 사실이 여러 곳에 저장되면서 생기는 이상 현상(삽입·수정·삭제 이상)을 없애는 과정입니다.

아래 주문 테이블을 단계별로 정리한다고 생각하면 설명하기 쉽습니다.

```text
order_lines(order_id, product_id, product_name, quantity, customer_id, customer_grade)
PK = (order_id, product_id)
```

| **정규형** | **조건** | **위 예시에서 고칠 점** |
| --- | --- | --- |
| 1NF | 모든 컬럼이 원자값이고 반복 그룹이 없음 | `products = 'A,B,C'`처럼 한 칸에 목록을 넣지 않고 행으로 펼친다 |
| 2NF | 1NF + 기본 키 일부에만 종속되는 컬럼(부분 함수 종속)이 없음 | `product_name`은 `product_id`에만, `customer_id`와 `customer_grade`는 `order_id`에만 종속 → `products(product_id, product_name)`, `orders(order_id, customer_id, customer_grade)`로 분리하고 `order_lines(order_id, product_id, quantity)`만 남김 |
| 3NF | 2NF + 키가 아닌 컬럼이 다른 키가 아닌 컬럼에 종속(이행 종속)되지 않음 | 분리한 `orders`에서 `customer_grade`는 `customer_id`를 거쳐 종속(`order_id → customer_id → customer_grade`) → `customers(customer_id, customer_grade)`로 분리 |
| BCNF | 모든 결정자가 후보 키 | 아래 예시 참고 |

BCNF는 3NF를 만족해도 남는 예외를 다룹니다. `수강(학생, 과목, 교수)`에서 "교수는 한 과목만 가르친다"는 규칙이 있으면 `교수 → 과목` 종속이 생기는데, 교수는 후보 키가 아닙니다. 이 경우 `(학생, 교수)`, `(교수, 과목)`으로 나누면 BCNF가 됩니다.

실무에서는 보통 3NF(또는 BCNF)까지를 기본으로 보고, 4NF·5NF는 다중값 종속이 뚜렷할 때만 의식합니다. 면접에서는 정의를 외우기보다 **"이 컬럼은 무엇에 종속되는가"를 물어 테이블을 나누는 과정**으로 설명하면 꼬리질문에 강해집니다.

정규화와 비정규화는 다음 트레이드오프로 정리합니다.

| **항목** | **정규화** | **비정규화** |
| --- | --- | --- |
| 장점 | 중복 감소, 무결성 유지, 수정 일관성 확보 | 조회 단순화, 조인 감소, 읽기 성능 개선 |
| 단점 | 조인이 많아질 수 있음 | 데이터 중복과 동기화 비용 발생 |
| 잘 맞는 경우 | 주문, 결제, 정산 같은 쓰기 정확도가 중요한 업무 | 피드, 목록, 대시보드처럼 읽기 비중이 큰 업무 |

원본 데이터는 정규화 중심으로 설계하고, 읽기 병목이 확인된 부분만 선택적으로 비정규화하거나 캐시, materialized view, 읽기 전용 모델로 푸는 흐름이 일반적입니다. 스키마 단위의 적용 기준은 [데이터 모델링 (Data Modeling)](data-modeling.md), 시스템 설계 관점에서 왜 비정규화를 선택하는지는 [데이터베이스 설계 (Database Design)](../system-design/database-design.md) 문서에서 다룹니다.

---

## 운영 포인트

RDBMS와 SQL을 실무에서 잘 다룬다는 말은 다음 항목을 같이 본다는 뜻입니다.

- **슬로우 쿼리 로그:** 어떤 SQL이 실제로 느린지 확인
- **실행 계획 변화:** 배포나 통계 갱신 이후 계획이 바뀌었는지 확인
- **락 대기:** 성능 문제처럼 보이지만 실제로는 트랜잭션 경합일 수 있음
- **인덱스 사용률:** 거의 안 쓰는 인덱스는 쓰기 비용만 늘릴 수 있음
- **데이터 증가 추세:** 지금 빠른 쿼리도 10배 데이터에서 유지되는지 확인

RDBMS 운영은 "SQL을 쓸 줄 안다"로 끝나지 않습니다.

- 실행 계획을 읽을 수 있어야 합니다.
- 인덱스의 대가를 이해해야 합니다.
- 스키마 변경이 쿼리 성능에 어떤 영향을 주는지 볼 수 있어야 합니다.

읽기 확장과 replica lag, 파티셔닝, 샤딩 같은 주제는 [데이터베이스 스케일링 (Database Scaling)](scaling.md) 문서에서 다룹니다.

---

## 면접 포인트

- **RDBMS의 강점은 무결성, 조인, 트랜잭션, 질의 유연성에 있습니다.**
- **SQL의 논리적 처리 순서는 FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY → LIMIT이고, 그래서 `WHERE`에서 `SELECT` 별칭을 쓸 수 없습니다.**
- **`LEFT JOIN`의 오른쪽 테이블 조건을 `WHERE`에 두면 사실상 `INNER JOIN`이 됩니다.**
- **조인 알고리즘(Nested Loop, Hash, Merge)은 데이터 크기와 인덱스 유무에 따라 옵티마이저가 고릅니다.**
- **2NF는 부분 함수 종속, 3NF는 이행 종속을 제거하고, BCNF는 모든 결정자가 후보 키가 되도록 합니다.**
- **정규화와 비정규화는 절대선이 아니라 읽기 패턴과 무결성 요구에 따른 선택입니다.**

---

## 참고 자료

[^postgres-indexes]: [PostgreSQL Docs, "Indexes"](https://www.postgresql.org/docs/current/indexes.html)
[^mysql-join]: [MySQL 8.4 Reference Manual, "Nested-Loop Join Algorithms"](https://dev.mysql.com/doc/refman/8.4/en/nested-loop-joins.html)
[^mysql-hash-join]: [MySQL 8.4 Reference Manual, "Hash Join Optimization"](https://dev.mysql.com/doc/refman/8.4/en/hash-joins.html)
