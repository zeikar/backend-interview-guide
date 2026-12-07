---
title: PostgreSQL / MySQL
description: PostgreSQL과 MySQL의 MVCC 구현, 저장 구조, 인덱스, 복제 운영 차이와 선택 포인트를 비교해 정리했습니다.
parent: 데이터베이스
nav_order: 5
---

# PostgreSQL / MySQL

## 목차

- [PostgreSQL과 MySQL을 왜 같이 묻는가](#postgresql과-mysql을-왜-같이-묻는가)
- [공통점과 큰 차이](#공통점과-큰-차이)
- [MVCC 구현 차이](#mvcc-구현-차이)
  - [PostgreSQL: heap에 새 버전, VACUUM이 정리](#postgresql-heap에-새-버전-vacuum이-정리)
  - [MySQL InnoDB: 제자리 갱신, undo log에 이전 버전](#mysql-innodb-제자리-갱신-undo-log에-이전-버전)
  - [격리 수준 동작 차이](#격리-수준-동작-차이)
- [저장 구조와 인덱스의 차이](#저장-구조와-인덱스의-차이)
- [JSON, 확장성, 기능 활용](#json-확장성-기능-활용)
- [복제와 장애 전환](#복제와-장애-전환)
- [운영 시 자주 보는 지표](#운영-시-자주-보는-지표)
- [실무에서 자주 나오는 설계 포인트](#실무에서-자주-나오는-설계-포인트)
- [언제 무엇이 더 잘 맞는가](#언제-무엇이-더-잘-맞는가)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## PostgreSQL과 MySQL을 왜 같이 묻는가

백엔드 면접에서 PostgreSQL과 MySQL은  
둘 중 무엇이 더 좋으냐를 고르는 문제라기보다, **같은 관계형 데이터베이스라도 내부 구조가 다르고, 그 차이가 운영 비용과 스키마 설계로 이어진다는 점을 설명할 수 있는가**를 보는 질문에 가깝습니다.

보통 다음 흐름으로 이어집니다.

- 둘 다 MVCC인데 무엇이 다른가
- 같은 UUID PK인데 왜 MySQL에서 더 비싸다고 하는가
- JSON, 확장 기능, 복제 운영은 어떻게 다른가
- 우리 서비스에는 어느 쪽이 더 자연스러운가

이 문서는 **엔진 선택론보다 구현·운영 관점**에 집중합니다.  
관계형 모델과 SQL의 기본은 [RDBMS와 SQL](sql-and-rdbms.md), 스키마 설계는 [데이터 모델링](data-modeling.md), 성능 튜닝은 [데이터베이스 최적화](optimization.md) 문서와 연결해서 보면 좋습니다.

---

## 공통점과 큰 차이

둘 다 대표적인 관계형 데이터베이스이고, 트랜잭션, 인덱스, 복제, 실행 계획, 제약 조건 같은 핵심 기능을 제공합니다. MySQL은 실무에서 거의 InnoDB 스토리지 엔진을 기준으로 이야기하므로, 이 문서도 InnoDB를 기준으로 비교합니다.

| **항목** | **PostgreSQL** | **MySQL (InnoDB)** |
| --- | --- | --- |
| 테이블 저장 구조 | heap (행이 PK 순서와 무관하게 저장) | 클러스터드 인덱스 (행이 PK 순서로 저장) |
| MVCC 이전 버전 위치 | heap 안의 옛 tuple | undo log |
| 정리 작업 | `VACUUM` / autovacuum | purge 스레드 |
| 기본 격리 수준 | Read Committed | Repeatable Read |
| 강점 | partial/expression index, `JSONB`, 풍부한 타입, extension 생태계 | 넓은 보급과 운영 사례, PK 기반 조회에 유리한 구조, 성숙한 복제 도구 |
| 주의점 | autovacuum 튜닝, bloat 관리 | PK 설계가 저장 구조 전체에 영향, gap lock 동작 |

면접에서는 "PostgreSQL이 더 강력하다", "MySQL이 더 쉽다" 같은 단정 대신 **저장 구조와 MVCC 방식이 다르기 때문에 운영 포인트가 달라진다**는 흐름으로 설명하는 편이 좋습니다. 그 위에 팀의 운영 경험, 사용할 기능, 확장 전략을 얹으면 답변이 완성됩니다.

---

## MVCC 구현 차이

둘 다 MVCC(Multi-Version Concurrency Control)를 기본으로 사용합니다. 읽기는 스냅샷을 보고, 쓰기는 새 버전을 만들어서 읽기와 쓰기가 서로를 막지 않게 하는 원리는 같습니다. 차이는 **이전 버전을 어디에 두고, 누가 언제 정리하느냐**입니다.

### PostgreSQL: heap에 새 버전, VACUUM이 정리

PostgreSQL은 `UPDATE` 시 기존 행을 덮어쓰지 않고 **heap에 새 tuple을 추가**합니다. 옛 tuple은 그 버전을 볼 트랜잭션이 남아 있지 않으면 dead tuple이 되고, `VACUUM`(보통 autovacuum)이 그 공간을 재사용 가능하게 정리합니다.[^postgres-vacuum]

- **장점:** 롤백이 가볍고, 읽기가 이전 버전을 찾으러 다른 저장소를 거치지 않습니다.
- **비용:** 갱신이 잦은 테이블은 dead tuple이 쌓여 테이블과 인덱스가 부풀어 오릅니다(bloat).
- **HOT update:** 인덱스 컬럼이 바뀌지 않고 같은 페이지에 공간이 있으면 인덱스를 갱신하지 않는 최적화가 있어, 자주 바뀌는 컬럼을 인덱스에 넣지 않는 설계가 의미를 가집니다.
- **XID wraparound:** 트랜잭션 ID가 32비트라 오래된 행을 주기적으로 freeze해야 합니다. autovacuum이 이 작업도 맡기 때문에 끄면 안 되는 이유가 됩니다.

### MySQL InnoDB: 제자리 갱신, undo log에 이전 버전

InnoDB는 행을 **클러스터드 인덱스 안에서 제자리 갱신**하고, 이전 버전을 재구성할 정보를 **undo log**(rollback segment)에 남깁니다. 스냅샷 읽기가 옛 버전을 필요로 하면 undo log를 따라가 그 시점의 행을 만들어 냅니다. 어떤 스냅샷도 더 이상 필요로 하지 않는 undo 기록은 purge가 지웁니다.[^mysql-mvcc]

- **장점:** 테이블 본체가 덜 부풀고, 별도의 VACUUM 운영이 필요 없습니다.
- **비용:** 오래된 스냅샷을 읽을수록 undo 체인을 길게 따라가야 해서 읽기가 느려집니다.
- **운영 포인트:** purge가 밀리면 undo가 쌓입니다. `SHOW ENGINE INNODB STATUS`의 history list length가 이 지표입니다.

두 엔진 모두에서 **장기 트랜잭션이 가장 흔한 MVCC 사고 원인**입니다. 다만 증상이 다릅니다.

| **장기 트랜잭션의 영향** | **PostgreSQL** | **MySQL InnoDB** |
| --- | --- | --- |
| 무엇이 쌓이나 | dead tuple (VACUUM이 못 지움) | undo log (purge가 못 지움) |
| 증상 | 테이블·인덱스 bloat, 스캔 느려짐 | undo tablespace 증가, 오래된 스냅샷 읽기 느려짐 |
| 대응 | `idle_in_transaction_session_timeout`, 장기 트랜잭션 모니터링 | 트랜잭션을 짧게 끊기, history list length 모니터링 |

"PostgreSQL과 MySQL의 MVCC 차이는?"이라는 질문에는 이 한 문장으로 시작하면 됩니다. **"PostgreSQL은 새 버전을 테이블에 쌓고 VACUUM이 치우며, InnoDB는 제자리에서 고치고 옛 버전을 undo log에 둔 뒤 purge가 치운다."**

### 격리 수준 동작 차이

기본 격리 수준이 다를 뿐 아니라, 같은 이름의 격리 수준도 동작이 다릅니다.[^postgres-transaction-iso][^mysql-consistent-read]

- **PostgreSQL Repeatable Read:** 트랜잭션 시작 시점 스냅샷을 끝까지 봅니다. **내 스냅샷 이후에** 다른 트랜잭션이 갱신·커밋한 행을 수정하려 하면 `could not serialize access due to concurrent update` 오류로 실패하므로, 애플리케이션이 재시도해야 합니다.
- **InnoDB Repeatable Read:** 일반 `SELECT`는 스냅샷을 읽지만, `UPDATE`, `DELETE`, `SELECT ... FOR UPDATE` 같은 locking read는 **최신 커밋본**을 대상으로 동작합니다. 오류 없이 진행되는 대신, 읽은 값으로 계산해서 쓰는 패턴은 갱신 유실(Lost Update)이 생길 수 있어 locking read나 조건부 `UPDATE`를 써야 합니다.
- **InnoDB의 gap lock, next-key lock:** locking read와 범위 조건에서 인덱스 레코드 사이 간격까지 잠가 phantom을 막습니다. 대신 예상보다 넓은 범위의 insert가 막힐 수 있습니다.[^mysql-innodb-locking]

이상 현상별 비교는 [데이터베이스 트랜잭션과 일관성](transaction.md), 락 실무 패턴은 [데이터베이스 동시성 제어와 락](concurrency-control-and-locking.md) 문서와 직접 연결됩니다.

---

## 저장 구조와 인덱스의 차이

MVCC 다음으로 중요한 축이 **테이블을 어떻게 저장하느냐**입니다.

- **InnoDB는 클러스터드 인덱스(Clustered Index):** 테이블 자체가 PK 순서로 정렬된 B-Tree이고, 리프 페이지에 행 데이터가 들어 있습니다. PK가 없으면 NOT NULL UNIQUE 인덱스나 숨은 row ID를 대신 씁니다. **세컨더리 인덱스의 리프에는 행 위치가 아니라 PK 값이 들어 있어서**, 세컨더리 인덱스로 찾은 뒤 PK로 클러스터드 인덱스를 한 번 더 탐색합니다.[^mysql-clustered-index]
- **PostgreSQL은 heap + 인덱스:** 행은 heap에 삽입 순서와 무관하게 놓이고, PK 인덱스를 포함한 모든 인덱스가 heap의 물리 위치(TID)를 가리킵니다. PK 인덱스도 다른 인덱스와 구조상 동등합니다.

이 차이가 다음 질문의 근거가 됩니다.

| **질문** | **InnoDB 관점** | **PostgreSQL 관점** |
| --- | --- | --- |
| 랜덤 PK는 왜 비싼가 | 행 자체가 PK 순서로 저장되므로, 랜덤 PK는 테이블 전체에 page split과 단편화를 일으킴 | PK 인덱스 한 개의 삽입 위치만 흩어짐. 비용은 있지만 영향 범위가 작음 |
| 긴 PK는 왜 나쁜가 | 모든 세컨더리 인덱스에 PK가 복사되므로 인덱스 전체가 커짐 | 다른 인덱스는 TID를 가리키므로 PK 길이의 영향이 PK 인덱스에 한정됨 |
| PK 범위 조회 | 행이 PK 순서로 모여 있어 매우 유리 | 인덱스 순서와 heap 순서가 달라 랜덤 I/O가 섞일 수 있음 |
| 커버링 인덱스 | 세컨더리 인덱스에 PK가 포함되므로 PK 컬럼은 자동으로 커버됨 | `INCLUDE` 컬럼과 visibility map 상태에 따라 index-only scan 여부가 갈림 |

인덱스 설계에서 엔진별로 자주 쓰는 도구도 다릅니다.

- **PostgreSQL:** partial index, expression index, GIN/GiST 같은 다양한 인덱스 타입이 강점입니다.[^postgres-partial-index]
- **MySQL:** 기능 폭은 좁지만 8.0 이후 functional key part(표현식 인덱스), invisible index, descending index를 지원합니다.
- **공통:** 복합 인덱스는 두 엔진 모두 leftmost prefix 원칙을 따르고, MySQL 8.0 이후와 PostgreSQL 18부터는 선두 컬럼 조건이 없을 때도 일부 상황에서 skip scan을 쓸 수 있습니다. 컬럼 순서 규칙은 [데이터베이스 최적화](optimization.md)에서 다룹니다.

예를 들어 soft delete 테이블에서 활성 행만 이메일 유일성을 지키려면 PostgreSQL은 partial unique index로 바로 풀립니다.

```sql
CREATE UNIQUE INDEX uniq_users_email_active
ON users (email)
WHERE deleted_at IS NULL;
```

MySQL은 partial index가 없으므로, 삭제된 행이면 NULL이 되는 표현식으로 unique 인덱스를 만드는 식으로 우회합니다(UNIQUE 인덱스는 NULL 중복을 허용).

```sql
CREATE UNIQUE INDEX uniq_users_email_active
ON users ((IF(deleted_at IS NULL, email, NULL)));
```

엔진 차이를 말할 때는 "무슨 기능이 있다"보다 **같은 문제를 어떤 인덱스 전략으로 푸는가**로 연결하는 편이 좋습니다.

---

## JSON, 확장성, 기능 활용

### PostgreSQL

- `JSONB`는 파싱된 바이너리 형식으로 저장되고 GIN 인덱스로 내부 키 검색을 가속할 수 있습니다.[^postgres-json]
- 배열, range type, CTE, window function, 그리고 PostGIS, `pg_trgm`, `pgvector` 같은 extension으로 기능을 넓힐 수 있습니다.
- 관계형 모델을 유지하면서 일부 반정형 데이터를 같이 다루기 좋습니다.

### MySQL

- JSON 타입과 함수, generated column을 이용한 JSON 필드 인덱싱을 지원합니다.[^mysql-json]
- 다만 JSON 내부를 자주 검색해야 한다면 필요한 필드를 generated column으로 꺼내 인덱스를 거는 식의 설계가 필요합니다.

JSON 지원 여부만 말하면 답변이 얕아집니다.

- 문서형 요구가 일부 섞였을 때 PostgreSQL의 `JSONB`를 활용할 수 있음
- 하지만 조인과 제약이 많은 핵심 모델은 여전히 관계형으로 두는 편이 자연스러움
- JSON을 쓴다고 해서 모델링 문제 자체가 사라지는 것은 아님

즉, JSON은 "NoSQL 대체"가 아니라 **관계형 모델 안에서 반정형 데이터를 어디까지 흡수할지**에 대한 선택으로 설명하는 편이 좋습니다.

---

## 복제와 장애 전환

둘 다 읽기 복제본과 장애 전환 구성이 가능합니다.[^postgres-replication][^mysql-replication]

공통 핵심은 다음입니다.

- 읽기 확장과 쓰기 확장은 분리해서 봐야 합니다.
- 비동기 복제는 replication lag와 failover 시 데이터 유실 가능성을 동반합니다.
- 장애 전환 시 애플리케이션 라우팅, 재동기화, read/write split 전략을 같이 준비해야 합니다.

| **항목** | **PostgreSQL** | **MySQL** |
| --- | --- | --- |
| 기본 복제 | WAL 기반 streaming replication (물리 복제) | binlog 기반 복제, GTID로 위치 추적 |
| 논리 복제 | logical replication (테이블 단위, 버전 간 이관에 활용) | binlog row format 자체가 논리 형식 |
| 유실 줄이기 | synchronous replication | semi-synchronous replication, Group Replication |
| 장애 전환 도구 예 | Patroni, 관리형 서비스 | InnoDB Cluster, Orchestrator, 관리형 서비스 |
| 운영 포인트 | replication slot이 WAL을 붙잡아 디스크가 차는 문제 | 복제 스레드 상태, GTID 일관성 |

면접에서는 "복제본을 둡니다"보다 **lag가 생기면 어떤 요청은 primary로 보내고, failover 때 무엇이 바뀌는지**까지 말하는 편이 좋습니다.

읽기 확장과 replica lag는 [데이터베이스 스케일링](scaling.md) 문서와도 직접 연결됩니다.

---

## 운영 시 자주 보는 지표

공통적으로 자주 보는 지표는 다음과 같습니다.

- QPS / TPS
- p95, p99 latency
- replication lag
- lock wait, deadlock
- slow query
- buffer/cache hit ratio
- active connection 수
- disk I/O, WAL/binlog 증가율

### PostgreSQL에서 자주 보는 포인트

- autovacuum이 따라가고 있는가, dead tuple이 과도하게 쌓이지 않는가
- long-running transaction이나 idle in transaction 세션이 vacuum을 막고 있지 않은가
- 트랜잭션 ID age가 wraparound 경고 구간에 가까워지지 않는가
- 사용하지 않는 replication slot이 WAL을 붙잡고 있지 않은가

### MySQL에서 자주 보는 포인트

- InnoDB buffer pool hit ratio
- history list length (purge 지연)
- row lock wait
- redo/binlog 증가와 flush 패턴
- replica lag와 복제 스레드 상태

면접에서는 "모니터링합니다"보다 **어떤 병목을 보기 위해 어떤 지표를 먼저 볼지**를 연결해서 설명하는 편이 좋습니다.

---

## 실무에서 자주 나오는 설계 포인트

### UUID vs BIGINT

- **BIGINT (auto increment):** 작고 단조 증가해서 B-Tree 끝에만 삽입됩니다. 인덱스 친화적이지만 ID가 추측 가능하고, 여러 노드에서 독립 생성하기 어렵습니다.
- **UUIDv4 (랜덤):** 분산 생성과 외부 노출에 유리하지만, 삽입 위치가 무작위라 page split과 버퍼 캐시 효율 저하가 생깁니다. 16바이트라 저장 비용도 큽니다. **InnoDB에서는 행 자체가 PK 순서로 저장되고 모든 세컨더리 인덱스에 PK가 복사되므로 이 비용이 특히 큽니다.**
- **UUIDv7 (시간 정렬):** RFC 9562가 표준화한 형식으로, 앞부분이 타임스탬프라 대체로 증가 순서로 생성됩니다.[^rfc9562] 랜덤 UUID의 locality 문제를 크게 줄이면서 분산 생성 장점은 유지합니다. PostgreSQL 18부터 `uuidv7()` 함수가 내장됐고, 그 이전 버전이나 MySQL에서는 애플리케이션 라이브러리로 생성합니다.[^postgres-18-release]

UUIDv7은 생성 시각이 ID에 드러난다는 점을 감안해야 합니다. 그래서 내부 PK는 BIGINT나 UUIDv7로 두더라도, 외부에 노출하는 식별자는 별도 컬럼으로 두는 전략을 여전히 많이 씁니다. 분산 ID 선택의 설계 판단은 [분산 시스템](../system-design/distributed-systems.md) 문서를 참고합니다.

### soft delete + unique

- PostgreSQL은 partial unique index로 바로 풀 수 있습니다.
- MySQL은 앞의 예시처럼 표현식 인덱스나 generated column으로 우회하거나, 상태 컬럼을 unique 키에 포함하는 방식을 고민하게 됩니다.

### 갱신이 잦은 테이블

- PostgreSQL에서는 갱신마다 새 tuple이 생기므로, 카운터처럼 매우 자주 바뀌는 값은 별도 테이블로 분리하거나 `fillfactor`를 낮춰 HOT update 비율을 높이는 방법을 검토합니다.
- InnoDB에서는 같은 행에 대한 갱신이 행 락 경합으로 이어지기 쉬우므로, hot row를 분산하는 설계가 더 중요해집니다.

즉, 이 문서의 핵심은 기능 소개가 아니라 **엔진 차이가 실제 스키마 설계와 운영 비용에 어떻게 이어지는가**입니다.

---

## 언제 무엇이 더 잘 맞는가

### PostgreSQL이 더 자연스러운 경우

- 고급 SQL과 분석 쿼리를 많이 활용함
- partial index, `JSONB`, expression index, extension 같은 기능이 실무적으로 중요함
- 관계형 모델을 유지하면서도 유연한 기능 확장이 필요함

### MySQL이 더 자연스러운 경우

- 팀이 MySQL/InnoDB 운영 경험이 풍부함
- PK 기반 단건 조회와 단순 쓰기가 중심인 전형적인 OLTP 워크로드
- Vitess처럼 MySQL 기반 샤딩 생태계를 활용할 계획이 있음

선택 이유는 특정 엔진의 우열이 아니라 다음 네 가지로 설명합니다.

- 엔진 기능과 내부 구조
- 운영 팀의 숙련도
- ORM/프레임워크 생태계
- 현재와 미래의 데이터 접근 패턴

---

## 면접 포인트

- **두 엔진 모두 MVCC를 쓰지만, PostgreSQL은 heap에 새 버전을 쌓고 VACUUM이 정리하며, InnoDB는 제자리 갱신 후 이전 버전을 undo log에 두고 purge가 정리합니다.**
- **장기 트랜잭션은 PostgreSQL에서는 bloat, InnoDB에서는 undo 증가로 나타나므로 양쪽 모두에서 피해야 합니다.**
- **InnoDB는 클러스터드 인덱스라 PK 순서로 행이 저장되고 세컨더리 인덱스가 PK를 담으므로, 랜덤 UUIDv4나 긴 PK의 비용이 PostgreSQL보다 큽니다.**
- **UUID를 PK로 쓰려면 시간 정렬 UUIDv7(RFC 9562)이 대안이고, PostgreSQL 18부터 `uuidv7()`이 내장됐습니다.**
- **같은 Repeatable Read라도 PostgreSQL은 충돌 시 serialization failure를 내고, InnoDB는 locking read가 최신 커밋본을 읽는다는 차이를 설명할 수 있어야 합니다.**
- **엔진 선택은 우열이 아니라 저장 구조, 사용 기능, 팀의 운영 경험, 접근 패턴으로 설명합니다.**

---

## 참고 자료

[^postgres-vacuum]: [PostgreSQL Docs, "Routine Vacuuming"](https://www.postgresql.org/docs/current/routine-vacuuming.html)
[^mysql-mvcc]: [MySQL 8.4 Reference Manual, "InnoDB Multi-Versioning"](https://dev.mysql.com/doc/refman/8.4/en/innodb-multi-versioning.html)
[^postgres-transaction-iso]: [PostgreSQL Docs, "Transaction Isolation"](https://www.postgresql.org/docs/current/transaction-iso.html)
[^mysql-consistent-read]: [MySQL 8.4 Reference Manual, "Consistent Nonlocking Reads"](https://dev.mysql.com/doc/refman/8.4/en/innodb-consistent-read.html)
[^mysql-innodb-locking]: [MySQL 8.4 Reference Manual, "InnoDB Locking"](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html)
[^mysql-clustered-index]: [MySQL 8.4 Reference Manual, "Clustered and Secondary Indexes"](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)
[^postgres-partial-index]: [PostgreSQL Docs, "Partial Indexes"](https://www.postgresql.org/docs/current/indexes-partial.html)
[^postgres-json]: [PostgreSQL Docs, "JSON Types"](https://www.postgresql.org/docs/current/datatype-json.html)
[^mysql-json]: [MySQL 8.4 Reference Manual, "The JSON Data Type"](https://dev.mysql.com/doc/refman/8.4/en/json.html)
[^postgres-replication]: [PostgreSQL Docs, "Log-Shipping Standby Servers"](https://www.postgresql.org/docs/current/warm-standby.html)
[^mysql-replication]: [MySQL 8.4 Reference Manual, "Replication"](https://dev.mysql.com/doc/refman/8.4/en/replication.html)
[^rfc9562]: [IETF, "RFC 9562: Universally Unique IDentifiers (UUIDs)"](https://www.rfc-editor.org/rfc/rfc9562)
[^postgres-18-release]: [PostgreSQL Docs, "Release 18"](https://www.postgresql.org/docs/release/18.0/)
