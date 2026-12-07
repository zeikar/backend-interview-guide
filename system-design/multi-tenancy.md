---
title: 멀티 테넌시 (Multi-Tenancy)
description: 격리 수준, 비용, 운영 복잡도 사이의 멀티 테넌시 설계 트레이드오프를 다룹니다.
parent: 시스템 디자인
nav_order: 16
---

# 멀티 테넌시 (Multi-Tenancy)

## 목차

- [멀티 테넌시를 왜 묻는가](#멀티-테넌시를-왜-묻는가)
- [멀티 테넌시란](#멀티-테넌시란)
- [격리 전략 비교](#격리-전략-비교)
- [Shared Database Shared Schema](#shared-database-shared-schema)
- [Shared Database Separate Schema](#shared-database-separate-schema)
- [Separate Database](#separate-database)
- [Tenant Isolation과 보안](#tenant-isolation과-보안)
- [Noisy Neighbor와 성능 격리](#noisy-neighbor와-성능-격리)
- [커스터마이징과 운영 복잡도](#커스터마이징과-운영-복잡도)
- [트레이드오프](#트레이드오프)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 멀티 테넌시를 왜 묻는가

백엔드 면접에서 멀티 테넌시는  
"tenant_id 컬럼을 넣는가"보다 **격리, 비용, 운영 단순화 사이에서 어떤 구조를 고를 것인가**를 보는 질문에 가깝습니다.

보통 다음 질문으로 이어집니다.

- 고객사 데이터를 어디까지 분리할 것인가
- 큰 고객 한 곳이 전체 성능에 영향을 줄 수 있는가
- 고객별 커스터마이징은 어디까지 허용할 것인가
- 보안 사고가 나면 한 tenant에만 국한되는가

즉, 이 문서의 핵심은  
**멀티 테넌시를 저장 구조가 아니라 격리 전략으로 설명할 수 있는가**입니다.

데이터 구조 관점은 [데이터베이스 설계 (Database Design)](database-design.md),  
DB 모델링 관점은 [데이터 모델링 (Data Modeling)](../database/data-modeling.md),  
보안 경계는 [보안 설계 (Security Design)](security-design.md) 와 같이 보면 좋습니다.

---

## 멀티 테넌시란

멀티 테넌시는 하나의 서비스 플랫폼이  
여러 고객사나 조직 단위(tenant)를 동시에 수용하는 구조입니다.[^azure-multitenant]

핵심 질문은 다음 세 가지입니다.

- 데이터는 어디까지 분리할 것인가
- 리소스 사용량은 어떻게 격리할 것인가
- 기능 차이는 어디까지 허용할 것인가

"`tenant_id`를 둡니다"에서 멈추지 않고  
**데이터, 성능, 운영의 격리 수준을 어떤 비용으로 가져갈지**를 설명합니다.

---

## 격리 전략 비교

면접관이 AWS SaaS 문서의 용어로 묻는 경우가 많으므로 **Silo / Pool / Bridge** 모델과 함께 기억해 두면 좋습니다.[^aws-saas-models]

| **전략** | **SaaS 모델 용어** | **장점** | **주의점** |
| --- | --- | --- | --- |
| Shared DB / Shared Schema | Pool (모든 자원 공유) | 운영 단순, 비용 효율 | 격리와 실수 방지 장치가 더 중요 |
| Shared DB / Separate Schema | Bridge에 가까움 (계층별로 공유와 분리를 섞음) | 논리적 분리 강화 | 스키마 관리와 운영 복잡도 증가 |
| Separate DB | Silo (tenant 전용 자원) | 강한 격리 | 비용, 운영 자동화, 관측성 부담 증가 |

Bridge는 특정 저장 구조라기보다 "애플리케이션 계층은 공유(pool), 데이터 계층은 분리(silo)"처럼 **계층마다 다른 모델을 섞는 방식**을 가리킵니다.

"분리할수록 좋다"가 아니라  
**고객 규모와 보안 요구에 따라 단계적으로 올린다**는 흐름으로 설명하면 자연스럽습니다.

---

## Shared Database Shared Schema

가장 단순한 형태입니다. 같은 테이블과 같은 스키마를 쓰고, `tenant_id` 같은 구분 컬럼으로 데이터를 나눕니다.

- **장점:** 비용 효율이 좋고, 신규 tenant 온보딩이 빠르며, 운영과 마이그레이션이 단순합니다.
- **단점:** 쿼리에서 tenant 조건이 빠지면 다른 고객 데이터가 섞여 나오고, noisy neighbor 영향이 큽니다.
- **주의점:** tenant별 커스터마이징이 어렵습니다.

이 구조를 "나쁜 구조"로 말하기보다  
**초기 SaaS나 표준화된 상품에서는 가장 현실적인 출발점**이라고 설명하는 편이 정확합니다.

---

## Shared Database Separate Schema

같은 DB 인스턴스 안에서 schema를 tenant별로 나누는 방식입니다.

- **장점:** 논리적 분리가 더 명확하고, tenant별 백업/복원이나 접근 통제에 유리할 수 있습니다.
- **단점:** schema 수가 많아지면 운영 복잡도가 늘고, migration이 tenant 수만큼 반복될 수 있습니다.
- **주의점:** 애플리케이션과 ORM이 요청마다 올바른 schema로 연결되도록 관리해야 합니다.

이 방식은 Shared Schema와 Separate Database 사이의 "중간 단계"로 보면 됩니다.  
격리는 강화되지만, 운영 자동화가 받쳐주지 않으면 빠르게 부담이 커질 수 있습니다.

---

## Separate Database

tenant별로 데이터베이스를 분리하는 방식입니다.

- **장점:** 강한 격리를 얻고, tenant별 성능·백업·보안 정책을 차등 적용할 수 있으며, 특정 tenant 이슈가 전체로 번질 가능성이 낮습니다.
- **단점:** 비용이 늘고 운영 대상 수가 크게 늘어납니다.
- **주의점:** provisioning, monitoring, migration 자동화가 필수입니다.

이 구조는 "엔터프라이즈 고객"이나  
"강한 보안·규제 분리 요구"에 잘 맞는 선택으로 설명하면 됩니다.

---

## Tenant Isolation과 보안

멀티 테넌시에서 가장 중요한 축 중 하나는 데이터 격리입니다.

대표 보호 장치는 다음과 같습니다.

- 모든 쿼리에 tenant scope 강제
- 서비스 계층에서 tenant context 전파
- 캐시 키와 메시지 키에도 tenant 경계 반영
- 관리자 기능의 tenant 전환 감사 로그 남김

"모든 쿼리에 tenant scope 강제"는 애플리케이션 필터만으로는 누락 한 번에 뚫릴 수 있습니다. 그래서 공유 스키마에서는 PostgreSQL의 **Row-Level Security(RLS)** 처럼 DB가 세션의 tenant 값으로 행을 걸러 주는 장치를 한 겹 더 두는 심층 방어를 검토합니다.[^postgres-rls] 대가는 정책 관리와 쿼리 계획 복잡도가 늘어난다는 점입니다.

규제가 강한 고객은 tenant별 암호화 키(BYOK)를 요구하기도 합니다. 키를 폐기하면 해당 tenant 데이터만 읽을 수 없게 되므로 격리 증거로도 쓰입니다.

결국 DB 구조만 말하기보다  
**애플리케이션, 캐시, 로그, 운영 도구까지 tenant 경계를 일관되게 유지한다**고 설명합니다.

---

## Noisy Neighbor와 성능 격리

같은 인프라를 공유하면 큰 tenant 한 곳이 전체에 영향을 줄 수 있습니다.

대표 문제는 다음과 같습니다.

- 특정 tenant의 과도한 배치 작업
- hot key / hot partition
- 검색 / 리포트 쿼리 폭주
- 캐시 오염

대응 방식은 다음과 같습니다.

- tenant별 rate limit / quota
- 읽기 전용 리포트 경로 분리
- 큰 tenant 분리 수용 (pool에서 silo로 승격)
- 워크로드별 큐 분리
- tenant별 사용량 메트릭으로 비용 배분과 이상 감지

핵심 원칙은 **"공유하되, 항상 동일하게 대우하지는 않는다"** 입니다. 큰 tenant를 silo로 옮기려면 tenant 단위로 데이터를 내보내고 옮길 수 있는 구조가 처음부터 있어야 하므로, `tenant_id`를 모든 테이블의 키에 포함해 두는 것이 이후 이전 비용을 줄입니다.

이때 tenant별 quota와 속도 제한을 어떻게 나눌지는 [레이트 리미팅 (Rate Limiting)](rate-limiting.md) 문서와 연결해서 설명하면 더 자연스럽습니다.

---

## 커스터마이징과 운영 복잡도

멀티 테넌시가 어려운 이유는 데이터만이 아닙니다.

다음도 같이 늘어납니다.

- tenant별 기능 차이
- 요금제별 제한
- 브랜딩 / 설정 차이
- 배포 순서와 마이그레이션 차이

커스터마이징을 많이 허용할수록  
코드 경로와 운영 경로가 tenant별로 갈라질 수 있습니다.

그래서 **데이터 격리와 기능 격리를 어디까지 허용할지 별도로 정한다**는 기준을 두는 편이 좋습니다. 기능 차이는 코드 분기보다 설정과 feature flag로 표현해야 배포 경로를 하나로 유지할 수 있습니다.

---

## 트레이드오프

| **선택** | **장점** | **주의점** |
| --- | --- | --- |
| 공유 구조 유지 (Pool) | 비용 효율, 운영 단순화 | 격리와 성능 충돌 가능 |
| tenant별 분리 강화 (Silo) | 보안과 성능 격리 강화 | 운영 자동화 부담 증가 |
| 큰 tenant만 별도 분리 | 현실적 절충안 | 구조가 혼합되어 복잡해질 수 있음 |

"정답 구조"를 말하기보다  
**고객 규모, 규제 요구, 운영 자동화 수준에 따라 분리 강도를 조절한다**고 정리합니다.

---

## 면접 포인트

- **멀티 테넌시는 `tenant_id` 컬럼 하나의 문제가 아니라 격리 전략의 문제입니다.**
- **shared schema(Pool), separate schema, separate database(Silo)는 비용과 격리 수준이 다릅니다.**
- **보안 격리는 DB뿐 아니라 캐시, 로그, 메시지, 운영 도구까지 같이 봐야 하며, RLS 같은 DB 수준 장치로 심층 방어를 더할 수 있습니다.**
- **noisy neighbor 대응과 tenant별 quota 전략을 말하면 답변이 실무적으로 들립니다.**
- **큰 고객만 별도 분리하는 혼합 전략도 현실적인 선택지입니다.**

---

## 참고 자료

[^azure-multitenant]: [Microsoft Azure Architecture Center, "Architect multitenant solutions on Azure"](https://learn.microsoft.com/azure/architecture/guide/multitenant/overview)
[^aws-saas-models]: [AWS Whitepaper, "SaaS Architecture Fundamentals: Silo, pool, and bridge models"](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/silo-pool-and-bridge-models.html)
[^postgres-rls]: [PostgreSQL Docs, "Row Security Policies"](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
