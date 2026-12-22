---
title: Kubernetes
description: Kubernetes 면접 질문으로 자주 나오는 Deployment와 StatefulSet 차이, probe 세 가지의 실패 결과, 롤링 업데이트 중 502가 나는 이유와 대응을 설명합니다.
parent: 클라우드와 인프라
nav_order: 3
---

# Kubernetes

## 목차

- [Kubernetes란](#kubernetes란)
- [왜 Kubernetes를 쓰는가](#왜-kubernetes를-쓰는가)
- [핵심 구성 요소](#핵심-구성-요소)
- [핵심 오브젝트](#핵심-오브젝트)
- [운영 포인트](#운영-포인트)
- [Pod 종료 과정과 무중단 배포](#pod-종료-과정과-무중단-배포)
- [Kubernetes의 장점](#kubernetes의-장점)
- [한계와 주의점](#한계와-주의점)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## Kubernetes란

**Kubernetes(K8s)** 는 컨테이너화된 워크로드와 서비스를 자동으로 배포, 확장, 운영하기 위한 오픈소스 오케스트레이션 플랫폼입니다.[^k8s-overview]

핵심은 **원하는 상태(desired state)를 선언하고 시스템이 그 상태를 맞추도록 한다**는 점입니다.[^k8s-objects]

예를 들어 운영자는 "이 서비스는 파드 3개로 항상 살아 있어야 한다"라고 선언하고, Kubernetes는 장애가 나도 그 상태를 복구하려고 동작합니다.

이 문서는 **핵심 오브젝트와 무중단 배포를 위한 운영 설정**을 다룹니다. 컨테이너 자체의 격리 원리는 [컨테이너 (Container)](container.md), 파드와 노드 수를 조절하는 기준은 [오토스케일링과 용량 계획 (Autoscaling and Capacity Planning)](autoscaling-and-capacity-planning.md) 문서에서 다룹니다.

---

## 왜 Kubernetes를 쓰는가

- **자동화된 운영:** 배포, 복구, 스케일링을 자동화하기 쉽습니다.
- **컨테이너 표준화:** 여러 서비스의 배포 방식을 하나의 플랫폼 위로 맞출 수 있습니다.
- **복구 능력:** 파드가 죽으면 다시 띄우고, 노드 장애에도 워크로드를 재스케줄링할 수 있습니다.
- **서비스 추상화:** 파드가 바뀌어도 Service 추상화로 안정적으로 접근할 수 있습니다.[^k8s-service]
- **플랫폼 일관성:** 온프레미스와 클라우드 환경을 어느 정도 같은 모델로 다룰 수 있습니다.

---

## 핵심 구성 요소

Kubernetes 클러스터는 크게 **control plane** 과 **worker node** 로 나뉩니다.[^k8s-overview]

### Control Plane

- **API Server:** 클러스터 상태를 바꾸는 모든 요청의 진입점
- **Scheduler:** 새 파드를 어느 노드에 올릴지 결정
- **Controller Manager:** 여러 컨트롤러를 실행하며 원하는 상태와 실제 상태의 차이를 계속 맞춤
- **etcd:** 클러스터 상태 저장소

### Worker Node

- **Kubelet:** 노드에서 파드 상태를 유지하는 에이전트
- **Container Runtime:** 실제 컨테이너 실행 계층
- **kube-proxy / CNI 계층:** 서비스 네트워킹과 트래픽 전달

운영 관점에서는 API Server로 선언하고, 컨트롤러와 스케줄러가 그 선언을 현실 상태에 반영하는 구조라고 보면 됩니다. 각 컨트롤러는 **watch → 현재 상태와 원하는 상태 비교 → 차이만큼 조치**를 반복하는 조정 루프(Reconciliation Loop)로 동작합니다.[^k8s-controller] 그래서 Pod가 하나 죽어도 누군가 명령을 내릴 필요 없이 replica 수가 다시 맞춰집니다.

---

## 핵심 오브젝트

### Pod

Kubernetes의 가장 작은 배포 단위입니다. 같은 Pod 안의 컨테이너는 네트워크 네임스페이스(IP와 포트 공간)를 공유하고, 볼륨은 Pod에 선언한 경우에만 함께 마운트해 공유합니다. 그래서 로그 수집기나 프록시 같은 보조 컨테이너를 사이드카로 붙일 수 있습니다.

### 워크로드 컨트롤러

Pod를 직접 만들기보다 목적에 맞는 컨트롤러에 맡깁니다.[^k8s-workloads][^k8s-config]

| **오브젝트** | **보장하는 것** | **대표 사용처** |
| --- | --- | --- |
| Deployment | 교체 가능한 동일 Pod N개, 롤링 업데이트와 롤백 | 무상태(stateless) 웹/API 서버 |
| StatefulSet | Pod별 고정 이름(`db-0`, `db-1`)과 DNS, Pod별 전용 볼륨(PVC), 순서 있는 생성·삭제 | DB, Kafka, ZooKeeper 같은 상태 저장 클러스터 |
| DaemonSet | 노드마다 Pod 1개 | 로그 수집, 모니터링 에이전트, CNI |
| Job / CronJob | 완료될 때까지 실행, 실패 시 재시도 / 일정에 따라 Job 생성 | 배치, 마이그레이션, 정기 작업 |

**"Deployment와 StatefulSet은 무엇이 다른가요?"** Pod를 서로 교체할 수 있는지가 다릅니다. Deployment의 Pod는 아무거나 죽고 새로 떠도 되지만, StatefulSet의 Pod는 재시작돼도 같은 이름과 같은 볼륨을 다시 붙잡습니다. 다만 StatefulSet이 복제나 장애 조치까지 해 주지는 않으므로, 상태 저장 시스템은 Operator나 관리형 서비스를 함께 검토합니다. 정기 작업의 중복 실행 문제는 [작업 스케줄링과 워크플로우 (Job Scheduling and Workflows)](job-scheduling-and-workflows.md)에서 다룹니다.

### Service

파드 집합을 안정적인 네트워크 엔드포인트로 노출하는 추상화입니다. 파드 IP는 재시작마다 바뀌지만, Service는 label selector로 대상 파드를 고르고 고정된 가상 IP와 DNS 이름을 제공합니다.[^k8s-service]

| **타입** | **노출 범위** | **용도** |
| --- | --- | --- |
| ClusterIP (기본값) | 클러스터 내부 가상 IP | 서비스 간 내부 호출 |
| NodePort | 모든 노드의 특정 포트 | 외부 LB를 직접 붙이거나 테스트할 때 |
| LoadBalancer | 클라우드 LB를 프로비저닝해 외부 노출 | 단일 서비스 외부 공개 |
| Headless (`clusterIP: None`) | 가상 IP 없이 DNS가 Pod IP 목록을 반환 | StatefulSet Pod 개별 접근, 클라이언트 측 분산 |

### Ingress와 Gateway API

여러 서비스를 L7(호스트/경로 기반)로 묶어 외부에 노출할 때는 Ingress를 써 왔습니다. 현재 Kubernetes는 Ingress API를 기능 동결(frozen) 상태로 두고 후속으로 **Gateway API**를 권장합니다. Ingress는 GA로 유지되어 제거 계획은 없지만 새 기능은 추가되지 않습니다.[^k8s-ingress] Gateway API는 인프라 팀이 관리하는 Gateway와 서비스 팀이 관리하는 HTTPRoute를 분리해 역할 경계를 나누고, 헤더 기반 라우팅이나 트래픽 가중치처럼 Ingress에서는 컨트롤러별 annotation에 의존하던 기능을 표준 필드로 다룹니다.[^k8s-gateway] 널리 쓰이던 커뮤니티 Ingress NGINX 컨트롤러는 유지보수가 종료되어 Gateway API 구현체로의 이전이 권장되므로, 신규 구성이라면 Gateway API 구현체를 우선 검토합니다.[^ingress-nginx-retirement]

### ConfigMap / Secret

- **ConfigMap:** 일반 설정 데이터
- **Secret:** 민감 정보 저장용 오브젝트

다만 Secret은 기본적으로 base64 인코딩일 뿐입니다. etcd 저장 시 암호화(EncryptionConfiguration, KMS provider 권장)와 RBAC 접근 제어는 별도로 설정해야 합니다.[^k8s-secret][^k8s-secret-good][^k8s-encrypt]

### PersistentVolume / PVC / StorageClass

Pod가 사라져도 남아야 하는 데이터는 볼륨으로 분리합니다. 애플리케이션은 PVC(PersistentVolumeClaim)로 "10Gi 디스크가 필요하다"고 요청하고, StorageClass가 클라우드 디스크 같은 실제 PV(PersistentVolume)를 동적으로 만들어 연결합니다.[^k8s-pv] 블록 디스크는 보통 특정 AZ에 묶이므로, 볼륨을 쓰는 Pod가 다른 AZ 노드로 옮겨 갈 수 없다는 제약도 함께 알아 둡니다.

---

## 운영 포인트

Kubernetes를 면접에서 설명할 때는 배포 자동화와 함께 **운영 안전장치**를 말합니다.

- **리소스 requests/limits:** 스케줄러는 requests를 기준으로 노드를 고르고, limits는 런타임 상한입니다. 메모리 limit을 넘으면 OOMKilled, CPU limit을 넘으면 스로틀링이 일어납니다.
- **스케줄링 제약:** affinity/anti-affinity, taint/toleration, topology spread constraints로 같은 서비스의 Pod를 여러 노드와 AZ에 나눠 배치합니다.
- **Rolling Update:** `maxSurge`와 `maxUnavailable`로 교체 속도를 조절합니다. 배포 전략 비교는 [배포 전략과 CI/CD (Deployment Strategies and CI/CD)](ci-cd-and-deployment.md)에서 다룹니다.
- **PodDisruptionBudget(PDB):** 노드 드레인이나 클러스터 업그레이드 같은 자발적 중단 중에도 최소 가용 Pod 수를 보장합니다.[^k8s-pdb]
- **오토스케일링:** HPA, Cluster Autoscaler는 [오토스케일링과 용량 계획 (Autoscaling and Capacity Planning)](autoscaling-and-capacity-planning.md)에서 다룹니다.
- **Namespace / RBAC:** 격리와 권한 제어의 기본입니다.
- **Secret 관리:** 기본 Secret만 믿지 말고 암호화, 최소 권한, 외부 secret store 연계를 검토합니다.[^k8s-secret-good]

### Probe 세 가지

| **Probe** | **실패하면** | **확인할 것** |
| --- | --- | --- |
| Startup | 컨테이너 재시작. 성공 전까지 다른 probe는 실행하지 않음 | 느리게 뜨는 앱의 초기화 완료 여부 |
| Readiness | Service 엔드포인트에서 제외(재시작 없음) | 지금 트래픽을 받아도 되는가 |
| Liveness | 컨테이너 재시작 | 프로세스가 교착 상태처럼 회복 불가능한가 |

readiness probe가 없으면 애플리케이션이 준비되기 전에 트래픽이 붙어 배포 때마다 오류가 튑니다.[^k8s-probes] 반대로 **liveness probe에 DB나 외부 API 확인을 넣으면** 의존성이 잠깐 느려졌을 때 모든 Pod가 동시에 재시작되는 연쇄 장애가 납니다. liveness는 프로세스 자체 상태만 보고, 의존성 상태는 readiness나 메트릭으로 다룹니다.

---

## Pod 종료 과정과 무중단 배포

"롤링 업데이트를 하는데 왜 배포 때마다 502가 나나요?"는 Kubernetes 운영의 단골 꼬리질문입니다. 원인은 Pod 종료 과정에서 **두 흐름이 동시에 진행된다**는 데 있습니다.[^k8s-termination]

1. Pod 삭제가 요청되면 API Server가 Pod를 Terminating 상태로 표시합니다.
2. kubelet은 `preStop` 훅을 실행한 뒤 컨테이너 메인 프로세스에 SIGTERM을 보냅니다.
3. **같은 시점에** 컨트롤 플레인은 이 Pod를 EndpointSlice에서 종료 중(not ready)으로 바꾸고, kube-proxy와 Ingress/LB가 이 변경을 비동기로 반영합니다.
4. `terminationGracePeriodSeconds`(기본 30초, preStop 시간 포함)가 지나도 남은 프로세스는 SIGKILL로 종료됩니다.

애플리케이션이 SIGTERM을 받자마자 종료하면, 아직 라우팅 정보를 갱신하지 못한 프록시가 이미 사라진 Pod로 요청을 보내 502가 납니다. 그래서 다음 세 가지를 함께 설정합니다.

```yaml
spec:
  terminationGracePeriodSeconds: 60   # preStop + 처리 중 요청 마무리 시간보다 길게
  containers:
    - name: api
      readinessProbe:
        httpGet: { path: /ready, port: 8080 }
      lifecycle:
        preStop:
          exec:
            command: ["sleep", "10"]  # 엔드포인트 제거가 전파될 시간 확보 (이미지에 sleep 필요)
```

- **preStop 지연:** 라우팅에서 빠질 시간을 몇 초 벌어 줍니다.
- **애플리케이션의 graceful shutdown:** SIGTERM을 받으면 새 연결을 받지 않고 처리 중인 요청을 끝낸 뒤 종료합니다.
- **grace period 조정:** 위 두 단계를 합친 시간보다 길게 잡습니다.

---

## Kubernetes의 장점

- **운영 자동화 수준이 높습니다.**
- **애플리케이션 복구와 스케일링이 체계적입니다.**
- **Service 추상화 덕분에 네트워크 구성이 단순해집니다.**
- **플랫폼 표준화와 팀 간 공통 운영 모델을 만들기 좋습니다.**
- **클라우드 네이티브 생태계와 잘 맞습니다.**

---

## 한계와 주의점

- **학습 비용:** 오브젝트, 네트워크, 스토리지, 보안까지 이해해야 합니다.
- **운영 복잡도:** 클러스터 자체가 하나의 분산 시스템입니다.
- **관측성 필요:** 로깅, 모니터링, 트레이싱이 없으면 운영이 빠르게 어려워집니다.
- **보안 기본값 한계:** Secret, Pod 권한, 네트워크 정책을 별도 설계해야 합니다.[^k8s-secret-good]
- **과한 도입 위험:** 작은 서비스에 무조건 Kubernetes를 쓰면 운영비만 늘 수 있습니다.

Kubernetes는 강력하지만 "컨테이너를 쓰니까 자동으로 필요해지는 기술"은 아닙니다.

---

## 면접 포인트

- **Kubernetes는 컨테이너 실행 도구가 아니라 desired state 기반 오케스트레이션 플랫폼입니다.**
- **Pod, Deployment, Service 역할을 구분하고, Deployment와 StatefulSet은 Pod가 교체 가능한지로 구분합니다.**
- **Service 타입(ClusterIP, NodePort, LoadBalancer, Headless)과 L7 진입점(Ingress, 후속인 Gateway API)을 나눠 설명합니다.**
- **Secret은 기본적으로 암호화 저장이 아니라 base64 인코딩이라는 점을 알고 있어야 합니다.**
- **probe는 startup/readiness/liveness의 실패 결과가 다르고, liveness에 외부 의존성을 넣으면 연쇄 재시작이 납니다.**
- **무중단 배포는 엔드포인트 제거와 SIGTERM이 동시에 진행된다는 점을 알고 preStop, graceful shutdown, grace period로 대응합니다.**
- **작은 서비스에 과도한 플랫폼이 될 수 있다는 트레이드오프도 언급합니다.**

---

## 참고 자료

[^k8s-overview]: [Kubernetes Docs, "Concepts"](https://kubernetes.io/docs/concepts/)
[^k8s-objects]: [Kubernetes Docs, "Objects In Kubernetes"](https://kubernetes.io/docs/concepts/abstractions/overview/)
[^k8s-service]: [Kubernetes Docs, "Service"](https://kubernetes.io/docs/concepts/services-networking/service/)
[^k8s-config]: [Kubernetes Docs, "Kubernetes Configuration Best Practices"](https://kubernetes.io/docs/concepts/configuration/overview/)
[^k8s-secret]: [Kubernetes Docs, "Secrets"](https://kubernetes.io/docs/concepts/configuration/secret/)
[^k8s-secret-good]: [Kubernetes Docs, "Good practices for Kubernetes Secrets"](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)
[^k8s-encrypt]: [Kubernetes Docs, "Encrypting Confidential Data at Rest"](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
[^k8s-controller]: [Kubernetes Docs, "Controllers"](https://kubernetes.io/docs/concepts/architecture/controller/)
[^k8s-workloads]: [Kubernetes Docs, "Workloads"](https://kubernetes.io/docs/concepts/workloads/)
[^k8s-ingress]: [Kubernetes Docs, "Ingress"](https://kubernetes.io/docs/concepts/services-networking/ingress/)
[^k8s-gateway]: [Kubernetes Docs, "Gateway API"](https://kubernetes.io/docs/concepts/services-networking/gateway/)
[^ingress-nginx-retirement]: [Kubernetes Blog, "Ingress NGINX Retirement: What You Need to Know"](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/)
[^k8s-pv]: [Kubernetes Docs, "Persistent Volumes"](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
[^k8s-pdb]: [Kubernetes Docs, "Disruptions"](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/)
[^k8s-probes]: [Kubernetes Docs, "Configure Liveness, Readiness and Startup Probes"](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
[^k8s-termination]: [Kubernetes Docs, "Termination of Pods"](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/)
