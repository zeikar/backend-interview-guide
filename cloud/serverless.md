---
title: 서버리스 (Serverless)
description: 서버리스 실행 모델, 콜드 스타트, 운영 트레이드오프를 살펴봅니다.
parent: 클라우드와 인프라
nav_order: 4
---

# 서버리스 (Serverless)

## 목차

- [서버리스란](#서버리스란)
- [서버리스의 대표 모델](#서버리스의-대표-모델)
- [서버리스의 장점](#서버리스의-장점)
- [서버리스의 한계와 트레이드오프](#서버리스의-한계와-트레이드오프)
- [대규모 트래픽 환경에서의 서버리스](#대규모-트래픽-환경에서의-서버리스)
- [실무 운영 포인트](#실무-운영-포인트)
- [적합한 사용 사례](#적합한-사용-사례)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 서버리스란

**서버리스(Serverless)** 는 개발자가 서버 프로비저닝과 운영을 직접 관리하지 않고, 코드나 기능 단위를 실행하는 클라우드 운영 모델입니다.  
이름이 서버가 없다는 뜻은 아니고, **서버 관리를 클라우드 사업자가 추상화한다**는 의미에 가깝습니다.

서버리스를 설명할 때 보통 다음 특성이 같이 따라옵니다.

- 이벤트 기반 실행
- 자동 확장
- 사용량 기반 과금
- 무상태 실행 단위 중심 설계

---

## 서버리스의 대표 모델

### FaaS

**FaaS(Function as a Service)** 는 가장 대표적인 서버리스 모델입니다.

- 함수 단위로 코드를 배포합니다.
- 이벤트가 들어오면 실행됩니다.
- 실행 시간, 메모리, 동시성 같은 제약 안에서 동작합니다.

대표 예시는 AWS Lambda, Azure Functions, Cloud Run functions(구 Google Cloud Functions)입니다.[^gcp-run-functions]

### BaaS

**BaaS(Backend as a Service)** 는 인증, 스토리지, 메시징, 데이터베이스 같은 백엔드 기능을 관리형 서비스로 소비하는 모델입니다.

### 서버리스 컨테이너

**서버리스 컨테이너**는 함수 대신 컨테이너 이미지를 올리고, 서버와 클러스터 관리는 플랫폼에 맡기는 모델입니다. Cloud Run, AWS Fargate가 대표적입니다.[^gcp-cloud-run][^aws-fargate]

- 언어, 런타임, 라이브러리 제약이 FaaS보다 적습니다.
- 기존 웹 서버를 거의 그대로 올릴 수 있고, 한 인스턴스가 여러 요청을 동시에 처리할 수 있습니다.
- 대신 이미지 빌드와 컨테이너 운영 지식이 필요하고, 이벤트 연동은 FaaS만큼 촘촘하지 않을 수 있습니다.

즉, 실무에서 서버리스는 "Lambda만 쓴다"가 아니라 **FaaS, 서버리스 컨테이너, 관리형 서비스의 조합**으로 구성되는 경우가 많습니다.

---

## 서버리스의 장점

- **운영 부담 감소:** 서버 패치, 오토스케일링, 인프라 프로비저닝 부담이 줄어듭니다.
- **빠른 출시:** 작은 기능 단위로 빠르게 배포할 수 있습니다.
- **비용 효율:** 유휴 시간이 많은 워크로드에서는 사용량 기반 과금이 유리할 수 있습니다.[^lambda-pricing]
- **자동 확장:** 요청 증가에 따라 실행 환경이 자동으로 늘어납니다.[^lambda-concurrency]
- **이벤트 중심 설계와 궁합:** S3 업로드, 큐 메시지 처리, 스케줄 잡처럼 이벤트 기반 업무와 잘 맞습니다.

---

## 서버리스의 한계와 트레이드오프

- **콜드 스타트:** 유휴 후 첫 호출이나 급격한 확장 시 초기화 지연이 발생할 수 있습니다.
- **실행 시간 제한:** 함수마다 분 단위 실행 시간 상한이 있습니다.[^lambda-limits] 상한을 넘을 수 있는 작업은 Step Functions 같은 워크플로우로 단계를 쪼개거나 컨테이너 배치로 옮깁니다.[^aws-step-functions]
- **상태 관리 어려움:** 함수 자체는 무상태로 보는 것이 기본이므로 상태는 외부 저장소로 분리해야 합니다.
- **플랫폼 종속성:** 이벤트 모델, IAM, 배포 방식이 클라우드별로 다릅니다.
- **관측성 복잡도:** 함수 수가 많아지면 로그와 트레이싱이 흩어질 수 있습니다.
- **비용 역전 가능성:** 호출이 매우 많고 지속적인 고부하라면 서버리스가 항상 더 싸지는 않습니다.

서버리스는 "운영이 없어지는 기술"이 아니라, **운영의 종류가 바뀌는 기술**입니다. 인프라 대신 이벤트 흐름, 권한, 비용, 관측성이 더 중요해집니다.

### 콜드 스타트의 원인과 완화

"콜드 스타트를 어떻게 줄이나요?"는 서버리스 면접에서 가장 자주 나오는 꼬리질문입니다. 콜드 스타트는 요청을 처리할 실행 환경이 없을 때 **실행 환경 생성 → 코드 다운로드 → 런타임 시작 → 핸들러 밖 초기화 코드 실행**을 거치느라 생기는 지연입니다.[^lambda-runtime-env]

- **초기화 비용 줄이기:** 배포 패키지와 의존성을 줄이고, 무거운 초기화는 꼭 필요한 것만 남깁니다.
- **미리 데워 두기:** provisioned concurrency로 초기화된 실행 환경을 일정 수 유지합니다. 지연은 사라지지만 쓰지 않아도 비용이 나갑니다.[^lambda-provisioned]
- **스냅샷 복원:** SnapStart는 초기화가 끝난 상태의 스냅샷에서 실행 환경을 복원합니다(지원 런타임 한정).[^lambda-snapstart]
- **요구 자체 재검토:** 항상 낮은 지연이 필요한 API라면 상시 실행 컨테이너가 더 맞을 수 있습니다.

---

## 대규모 트래픽 환경에서의 서버리스

서버리스는 대규모 트래픽을 자동으로 흡수할 수 있지만, 무한정 자유로운 것은 아닙니다.

- AWS Lambda는 동시성 모델을 기준으로 확장됩니다.[^lambda-concurrency]
- 계정/함수 단위 동시성 한도와 reserved concurrency, provisioned concurrency를 이해해야 합니다.[^lambda-concurrency][^lambda-reserved-concurrency]
- 호출량이 급증하면 함수는 빨리 늘어나지만, 뒤에 있는 DB나 외부 API가 그 속도를 못 버틸 수 있습니다. 실행 환경마다 DB 연결을 열면 연결 수가 폭증하므로, RDS Proxy 같은 연결 풀링 계층이나 reserved concurrency로 동시 연결 수를 묶어 둡니다.[^rds-proxy]

즉, 대규모 트래픽 환경에서는 다음 질문이 더 중요합니다.

- Lambda가 아니라 **백엔드 의존성**이 병목 아닌가
- 콜드 스타트가 사용자 경험에 치명적인가
- 비동기 큐와 배치 윈도우로 완충할 수 있는가

---

## 실무 운영 포인트

- **멱등성(idempotency):** 중복 이벤트가 들어와도 안전하게 처리해야 합니다.[^lambda-best-practices] 중복은 호출 방식에서 생깁니다.[^lambda-invocation]
  - **동기 호출:** API Gateway처럼 호출자가 응답을 기다립니다. 재시도는 호출자 몫입니다.
  - **비동기 호출:** Lambda가 이벤트를 내부 큐에 넣고, 실패하면 자동 재시도한 뒤 DLQ나 destination으로 보냅니다.[^lambda-async]
  - **이벤트 소스 매핑:** SQS, Kinesis 같은 소스를 Lambda가 폴링해 배치로 넘깁니다. 배치 일부가 실패하면 배치 전체가 재처리될 수 있으므로 부분 실패 응답을 설정합니다.
- **연결 재사용:** DB 클라이언트나 SDK 클라이언트는 핸들러 밖에서 재사용하는 편이 일반적입니다.[^lambda-best-practices]
- **동시성 제어:** 장애 시 reserved concurrency를 조정해 과도한 확장을 막을 수 있습니다.[^lambda-best-practices][^lambda-reserved-concurrency]
- **비용 관측:** 호출 수, 실행 시간, 메모리 설정, provisioned concurrency 비용을 함께 봐야 합니다.
- **비동기 이벤트 소스 조합:** SQS, EventBridge, 스트림과 함께 설계하면 급격한 트래픽을 더 안정적으로 흡수할 수 있습니다.

---

## 적합한 사용 사례

- 이벤트 기반 후처리
- 이미지 리사이징, 파일 변환
- 간헐적 API 백엔드
- 스케줄성 잡
- 관리형 서비스 중심의 빠른 프로토타이핑

반대로 다음에는 신중해야 합니다.

- 매우 긴 실행 시간의 작업
- 초저지연이 항상 필요한 API
- 연결 유지형 애플리케이션
- 지속적으로 높은 부하가 발생하는 워크로드

---

## 면접 포인트

- **서버리스는 서버가 없는 것이 아니라 서버 관리가 추상화된 운영 모델입니다.**
- **장점은 운영 단순화와 자동 확장이지만, 콜드 스타트의 원인과 완화책(provisioned concurrency, 초기화 최적화)까지 같이 말해야 합니다.**
- **대규모 트래픽에서 중요한 것은 Lambda 자체보다 뒤쪽 의존성의 병목과 동시성 제어입니다.**
- **idempotency, concurrency limit, 비용 관측을 함께 설명하면 실무형 답변이 됩니다.**
- **유휴가 많은 이벤트성 워크로드에는 강하지만, 항상 더 싸거나 더 빠른 것은 아닙니다.**

---

## 참고 자료

[^lambda-pricing]: [AWS Lambda Pricing](https://aws.amazon.com/lambda/pricing/)
[^lambda-concurrency]: [AWS Lambda Docs, "Understanding Lambda function scaling and concurrency"](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)
[^lambda-reserved-concurrency]: [AWS Lambda Docs, "Configuring reserved concurrency for a function"](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html)
[^lambda-best-practices]: [AWS Lambda Docs, "Best practices for working with AWS Lambda functions"](https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html)
[^gcp-run-functions]: [Google Cloud Blog, "Cloud Functions is now Cloud Run functions"](https://cloud.google.com/blog/products/serverless/google-cloud-functions-is-now-cloud-run-functions)
[^gcp-cloud-run]: [Google Cloud Docs, "What is Cloud Run"](https://cloud.google.com/run/docs/overview/what-is-cloud-run)
[^aws-fargate]: [Amazon ECS Docs, "AWS Fargate"](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html)
[^lambda-limits]: [AWS Lambda Docs, "Lambda quotas"](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
[^aws-step-functions]: [AWS Step Functions Docs, "What is Step Functions?"](https://docs.aws.amazon.com/step-functions/latest/dg/welcome.html)
[^lambda-runtime-env]: [AWS Lambda Docs, "Understanding the Lambda execution environment lifecycle"](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)
[^lambda-provisioned]: [AWS Lambda Docs, "Configuring provisioned concurrency"](https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html)
[^lambda-snapstart]: [AWS Lambda Docs, "Improving startup performance with Lambda SnapStart"](https://docs.aws.amazon.com/lambda/latest/dg/snapstart.html)
[^rds-proxy]: [Amazon RDS Docs, "Amazon RDS Proxy"](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy.html)
[^lambda-invocation]: [AWS Lambda Docs, "Understanding Lambda invocation methods"](https://docs.aws.amazon.com/lambda/latest/dg/lambda-invocation.html)
[^lambda-async]: [AWS Lambda Docs, "Invoking a Lambda function asynchronously"](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async.html)
