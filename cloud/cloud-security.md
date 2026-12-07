---
title: 클라우드 보안 (Cloud Security)
description: IAM, 네트워크 분리, 비밀 관리 등 클라우드 보안 면접 핵심을 다룹니다.
parent: 클라우드와 인프라
nav_order: 6
---

# 클라우드 보안 (Cloud Security)

## 목차

- [클라우드 보안을 왜 묻는가](#클라우드-보안을-왜-묻는가)
- [클라우드 보안이란](#클라우드-보안이란)
- [IAM 최소 권한](#iam-최소-권한)
- [User, Role, Service Account 구분](#user-role-service-account-구분)
- [Secret 관리와 Rotation](#secret-관리와-rotation)
- [네트워크 격리](#네트워크-격리)
- [저장/전송 구간 암호화](#저장전송-구간-암호화)
- [감사 로그와 권한 변경 추적](#감사-로그와-권한-변경-추적)
- [실무에서 자주 나는 사고 패턴](#실무에서-자주-나는-사고-패턴)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 클라우드 보안을 왜 묻는가

백엔드 면접에서 클라우드 보안은 "보안팀이 따로 본다"는 식으로 넘길 수 있는 주제가 아닙니다.

보통 다음 질문으로 이어집니다.

- 누가 어떤 리소스에 접근할 수 있는가
- 민감한 값은 어디에 두고 어떻게 회전시키는가
- 내부망과 외부망은 어떻게 나누는가
- 잘못된 권한 변경이나 이상 접근을 어떻게 발견하는가

즉, 이 문서의 핵심은  
**클라우드 운영에서 보안을 별도 기능이 아니라 기본 제약 조건으로 설계할 수 있는가**입니다.

이 문서는 클라우드 운영 관점에서 IAM, 비밀, 네트워크, 암호화를 **어떤 장치로 구현하고 운영하는지**를 다룹니다. 어떤 위협을 어느 계층에서 막을지 같은 설계 판단은 [보안 설계 (Security Design)](../system-design/security-design.md), 사용자 인증과 토큰 설계는 [인증과 인가 (Authentication & Authorization)](../system-design/authentication-and-authorization.md)에서 다룹니다.

클라우드 사업자와 사용자의 책임 경계는 [클라우드 컴퓨팅 (Cloud Computing)](cloud-computing.md)의 공동 책임 모델, 인프라 변경 관리 관점은 [IaC (Infrastructure as Code)](infrastructure-as-code.md), 플랫폼 운영 관점은 [Kubernetes](kubernetes.md), [서버리스 (Serverless)](serverless.md) 문서와 같이 보면 좋습니다.

---

## 클라우드 보안이란

클라우드 보안은 단순히 방화벽 하나를 두는 문제가 아닙니다.[^aws-wa-security]

보통 다음 층을 같이 봅니다.

- **신원과 권한:** 누가 무엇을 할 수 있는가
- **비밀 관리:** 키, 토큰, 비밀번호를 어떻게 보호하는가
- **네트워크 격리:** 어떤 경로로 어떤 트래픽이 오갈 수 있는가
- **암호화:** 저장 시, 전송 시 데이터를 어떻게 보호하는가
- **감사 가능성:** 누가 무엇을 바꿨는지 추적할 수 있는가

"보안을 강화합니다"는 답이 되지 않습니다.  
**권한, 비밀, 네트워크, 암호화, 감사 로그를 각각 어떤 장치로 다루는지**를 설명합니다.

---

## IAM 최소 권한

클라우드 보안에서 가장 기본적인 원칙은 **최소 권한(Least Privilege)** 입니다.[^aws-iam]

의미는 단순합니다.

- 꼭 필요한 리소스만
- 꼭 필요한 동작만
- 꼭 필요한 시간 동안만
허용하는 방식입니다.

예를 들어:

- 배치 작업은 S3 읽기만 필요한데 전체 관리자 권한을 주지 않음
- 운영자가 RDS 조회만 하면 되는 상황에서 삭제 권한까지 주지 않음
- CI 파이프라인이 특정 레지스트리와 배포 대상만 접근하도록 제한

최소 권한의 장점은 분명합니다.

- 권한 오남용 범위 축소
- 자격 증명 유출 시 피해 범위 제한
- 실수로 인한 대형 사고 확률 감소

하지만 비용도 있습니다.

- 권한 설계와 유지보수가 귀찮아짐
- 초기에는 권한 부족 오류가 자주 날 수 있음
- 팀이 무심코 `admin` 권한으로 우회하고 싶어질 수 있음

그래서 좋은 운영은 "권한을 엄격하게 준다"에서 끝나지 않고  
**권한을 좁게 주되, 왜 필요한지와 변경 절차를 같이 관리한다**는 방향입니다.

---

## User, Role, Service Account 구분

면접에서는 이 구분을 아는지 자주 봅니다. 아래 표는 AWS 용어 기준입니다. GCP에서 "Role"은 권한 묶음(예: `roles/storage.objectViewer`)이고, 워크로드 신원은 Service Account가 맡습니다. 즉 AWS의 IAM Role이 하는 "위임받는 신원" 역할을 GCP에서는 Service Account가 합니다.[^gcp-roles]

| **대상** | **주 용도** | **주의점** |
| --- | --- | --- |
| User | 사람 계정 | 장기 액세스 키 남용 주의 |
| Role | 임시 권한 위임 | 누가 assume하는지 경계 설정 필요 |
| Service Account | 애플리케이션/워크로드 신원 | 워크로드 단위 권한 분리 필요 |

### User

사람이 콘솔이나 CLI에 접근할 때 쓰는 신원입니다.

- 가능하면 장기 액세스 키보다 SSO / 임시 인증을 선호하는 편이 안전합니다.
- 공용 계정 공유는 피하는 편이 좋습니다.

### Role

사람이나 서비스가 **필요한 순간에만 임시로 권한을 위임받는** 개념입니다.

- AWS IAM Role
- GCP Service Account impersonation

운영에서는 role 기반 접근이 더 자연스럽습니다.

### Service Account

애플리케이션이나 워크로드가 쓰는 신원입니다.

- Kubernetes ServiceAccount
- 클라우드 런타임용 워크로드 아이덴티티

핵심은 **사람 신원과 워크로드 신원을 분리하고, 둘의 권한 범위를 다르게 관리하는 것**입니다.

### 장기 키 없이 워크로드에 권한 주기

"CI에서 클라우드 키를 어떻게 관리하나요?"에 대한 현재 표준 답은 **장기 액세스 키를 저장하지 않고, 신원 연동(Federation)으로 짧게 사는 자격 증명을 받는 것**입니다.

| **환경** | **방식** | **흐름** |
| --- | --- | --- |
| CI/CD (예: GitHub Actions) | OIDC 연동 | CI가 발급한 OIDC 토큰을 클라우드에 제시하고, 신뢰 정책 조건(저장소, 브랜치)이 맞으면 임시 자격 증명 발급[^github-oidc] |
| EKS | EKS Pod Identity, IRSA | Kubernetes ServiceAccount를 IAM Role에 연결해 Pod 단위로 권한 부여[^eks-pod-identity] |
| GKE | Workload Identity Federation for GKE | Kubernetes ServiceAccount가 IAM 권한을 직접 받거나 GCP Service Account를 가장[^gke-workload-identity] |

이렇게 하면 유출될 장기 키 자체가 없고, 자격 증명이 짧게 만료되며, 신뢰 정책 조건으로 "어느 저장소의 어느 브랜치만" 같은 세밀한 제한을 걸 수 있습니다. 대신 신뢰 정책을 너무 넓게 쓰면(예: 조직 전체 저장소 허용) 오히려 공격 경로가 되므로 조건을 좁게 잡아야 합니다.

---

## Secret 관리와 Rotation

비밀정보(secret)는 코드, 이미지, 로그, 평문 설정 파일에 남기지 않는 것이 기본입니다.[^owasp-secrets]

대표 예시는 다음과 같습니다.

- DB 비밀번호
- API 토큰
- 인증서
- 암호화 키

좋은 운영 패턴은 이렇습니다.

- secret manager에 저장
- 애플리케이션은 런타임에 주입받아 사용
- 접근 권한을 workload 단위로 제한 (Kubernetes Secret을 쓴다면 etcd 암호화와 RBAC까지[^k8s-secret-good])
- rotation 주기와 절차를 준비

관련 IaC 경계는 [IaC (Infrastructure as Code)](infrastructure-as-code.md) 문서와 직접 연결됩니다.

### 자주 하는 실수

- `.env` 파일을 그대로 커밋
- 컨테이너 이미지 안에 비밀번호를 포함해 빌드
- 로그에 토큰이나 connection string 출력
- 만료 없는 장기 키를 계속 사용

### Rotation

rotation은 단순히 키를 바꾸는 것이 아니라,  
**새 키 배포 → 구 키 제거 → 연결 검증**의 절차를 운영 가능한 형태로 만드는 것입니다.

"secret manager를 씁니다"에서 멈추지 않고,  
**누가 읽을 수 있고, 언제 바꾸고, 실패하면 어떻게 되돌릴지**까지 말해야 운영 답변이 됩니다.

CI/CD 파이프라인 안의 secret scanning은 [배포 전략과 CI/CD (Deployment Strategies and CI/CD)](ci-cd-and-deployment.md) 와도 연결됩니다.

---

## 네트워크 격리

클라우드 보안에서는 네트워크 경계를 어떻게 나누는지도 중요합니다.

보통 다음 개념을 묶어서 설명합니다.

- public subnet / private subnet
- ingress / egress
- security group / firewall rule / NACL
- bastion, VPN, private endpoint

핵심은 **외부에 노출할 것과 내부에만 둘 것을 먼저 분리하는 것**입니다.

예를 들어:

- ALB / API Gateway만 public
- 애플리케이션 서버와 DB는 private subnet
- DB는 애플리케이션 보안 그룹에서만 접근 허용

좋은 점:

- 불필요한 노출 면이 줄어듦
- 리소스별 허용 경로를 명확히 할 수 있음

주의점:

- 너무 넓은 egress 허용은 데이터 유출 경로가 될 수 있음
- `0.0.0.0/0` 인바운드 개방은 운영 실수의 대표 사례임
- 내부망이라도 무조건 신뢰하지 않고 세밀한 허용 규칙이 필요함

즉, 네트워크 보안은 "막는다"보다  
**어떤 트래픽만 통과시킬지 명시하는 문제**입니다.

---

## 저장/전송 구간 암호화

암호화는 크게 두 축으로 설명하면 좋습니다.

| **구간** | **대표 수단** | **주 목적** |
| --- | --- | --- |
| 저장 시 암호화 | 디스크/볼륨 암호화, DB 암호화, KMS | 저장 매체 유출 대비 |
| 전송 시 암호화 | TLS, mTLS, HTTPS | 네트워크 구간 도청/변조 방지 |

### 저장 시 암호화

- S3, EBS, RDS 같은 관리형 서비스 암호화 옵션
- KMS 기반 키 관리
- 백업 스냅샷 암호화

"KMS로 암호화한다"는 말의 실제 구조는 **봉투 암호화(Envelope Encryption)** 입니다.[^aws-kms-envelope]

1. 데이터마다 데이터 키(DEK, Data Encryption Key)를 만들어 데이터를 암호화합니다.
2. 데이터 키는 KMS 안에만 있는 키(KEK, Key Encryption Key)로 다시 암호화해 데이터 옆에 저장합니다.
3. 복호화할 때는 암호화된 데이터 키를 KMS에 보내 풀고, 그 키로 데이터를 복호화합니다.

이 구조 덕분에 대용량 데이터를 KMS로 보내지 않아도 되고, 상위 키는 KMS 밖으로 나오지 않습니다. 운영에서는 다음을 같이 결정합니다.

- **키 소유:** 사업자 관리형 키로 충분한지, 키 정책과 감사 로그를 직접 통제하는 고객 관리형 키(CMK)가 필요한지
- **키 회전:** 자동 회전을 켜면 새 데이터는 새 키 버전으로 암호화되고, 기존 데이터는 이전 버전으로 계속 복호화됩니다
- **권한 분리:** 데이터에 접근하는 권한과 키를 쓰는 권한을 분리해, 스토리지 권한만 탈취해서는 복호화할 수 없게 합니다

### 전송 시 암호화

- 외부 공개 API는 HTTPS 기본
- 내부 서비스 간에도 필요한 경우 TLS / mTLS 검토
- DB 연결도 TLS 사용 여부 확인

"암호화합니다" 대신 **어떤 데이터를 어떤 구간에서 어떤 키 체계로 보호하는가**를 말해야 꼬리질문에 버팁니다.

---

## 감사 로그와 권한 변경 추적

보안은 막는 것만으로 끝나지 않고,  
**누가 무엇을 했는지 나중에 추적할 수 있어야** 합니다.

대표 항목은 다음과 같습니다.

- IAM 정책 변경
- 보안 그룹 규칙 변경
- secret 접근 이력
- 관리자 권한 상승
- 데이터 export / snapshot 생성

감사 로그가 중요한 이유:

- 사고 원인 추적
- 내부 오남용 탐지
- 규제 / 감사 대응

좋은 운영은 보통 다음을 같이 둡니다.

- audit log 중앙 수집
- 권한 변경 알림
- 고위험 행동 탐지 규칙
- 로그 보존 정책

관측성과 운영 경보는 [로깅 및 모니터링 (Logging & Monitoring)](logging-monitoring.md) 문서와도 연결됩니다.

---

## 실무에서 자주 나는 사고 패턴

면접에서는 실제로 어떤 실수를 경계하는지도 자주 묻습니다.

- **과도한 권한:** 개발 편의를 위해 admin 권한을 그대로 부여
- **장기 키 방치:** 퇴사자 키, 오래된 액세스 키 미정리
- **잘못된 네트워크 개방:** DB, Redis, 관리 포트를 public으로 노출
- **secret 노출:** 코드 저장소, 이미지, 로그에 비밀정보 남김
- **감사 부재:** 누가 권한을 바꿨는지 나중에 추적 불가
- **암호화 경계 누락:** 백업이나 내부 통신은 괜찮다고 가정하고 방치
- **메타데이터 자격 증명 탈취:** SSRF 취약점으로 서버가 인스턴스 메타데이터 엔드포인트를 호출하게 만들어 임시 자격 증명을 빼냄. 세션 토큰이 필요한 IMDSv2를 강제하고, 인스턴스 Role 권한을 최소화해 대응함[^aws-imdsv2]

개별 계정의 실수를 조직 차원에서 막는 장치도 함께 둡니다.

- **조직 단위 가드레일:** AWS SCP나 GCP Organization Policy로 "특정 리전 외 리소스 생성 금지", "감사 로그 끄기 금지"처럼 어떤 관리자도 넘을 수 없는 상한을 겁니다.[^aws-scp]
- **지속 점검과 위협 탐지:** CSPM(설정 오류 점검)과 GuardDuty 같은 위협 탐지 서비스로 공개 버킷, 이상 API 호출을 계속 찾습니다.

결국 목표는 사고를 0으로 만드는 것보다 **사람 실수와 자동화 오류를 전제로, 피해 범위와 탐지 시간을 줄이는 장치를 두는 것**입니다.

---

## 면접 포인트

- **클라우드 보안의 핵심은 권한, 비밀, 네트워크, 암호화, 감사 로그를 각각 운영 가능한 방식으로 설계하는 것입니다.**
- **IAM 최소 권한은 보안 원칙이면서도 운영 비용이 따르는 선택이라, 변경 절차와 함께 설명하는 편이 좋습니다.**
- **사람 계정과 워크로드 신원은 분리하고, CI와 Pod에는 OIDC 연동 같은 단기 자격 증명을 씁니다.**
- **저장 시 암호화는 봉투 암호화 구조(DEK와 KMS 키)와 키 권한 분리까지 설명할 수 있어야 합니다.**
- **secret manager와 rotation, public/private 분리, 감사 로그 추적은 기본 운영 포인트입니다.**
- **해킹 방지만이 아니라 실수·권한 남용·유출 시 피해 범위 제한과 탐지 가능성을 같이 설명합니다.**

---

## 참고 자료

[^aws-wa-security]: [AWS Well-Architected, "Security Pillar"](https://docs.aws.amazon.com/wellarchitected/latest/security-pillar/welcome.html)
[^aws-iam]: [AWS Docs, "What is IAM?"](https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html)
[^gcp-roles]: [Google Cloud Docs, "Roles overview"](https://cloud.google.com/iam/docs/roles-overview)
[^github-oidc]: [GitHub Docs, "OpenID Connect"](https://docs.github.com/en/actions/security-for-github-actions/security-hardening-your-deployments/about-security-hardening-with-openid-connect)
[^eks-pod-identity]: [Amazon EKS Docs, "Learn how EKS Pod Identity grants pods access to AWS services"](https://docs.aws.amazon.com/eks/latest/userguide/pod-identities.html)
[^gke-workload-identity]: [Google Cloud Docs, "About Workload Identity Federation for GKE"](https://cloud.google.com/kubernetes-engine/docs/concepts/workload-identity)
[^owasp-secrets]: [OWASP, "Secrets Management Cheat Sheet"](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
[^k8s-secret-good]: [Kubernetes Docs, "Good practices for Kubernetes Secrets"](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
[^aws-kms-envelope]: [AWS KMS Docs, "AWS KMS cryptography essentials"](https://docs.aws.amazon.com/kms/latest/developerguide/kms-cryptography.html#enveloping)
[^aws-imdsv2]: [Amazon EC2 Docs, "Use the Instance Metadata Service to access instance metadata"](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-service.html)
[^aws-scp]: [AWS Organizations Docs, "Service control policies (SCPs)"](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html)
