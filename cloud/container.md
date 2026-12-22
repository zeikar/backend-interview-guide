---
title: 컨테이너 (Container)
description: 컨테이너가 작은 VM이 아닌 이유를 namespaces와 cgroups로 설명하고, Docker와 containerd, runc의 관계와 PID 1 시그널 문제까지 컨테이너 면접 질문으로 다룹니다.
parent: 클라우드와 인프라
nav_order: 2
---

# 컨테이너 (Container)

## 목차

- [컨테이너란](#컨테이너란)
- [이미지, 컨테이너, 런타임](#이미지-컨테이너-런타임)
- [컨테이너가 동작하는 핵심 기술](#컨테이너가-동작하는-핵심-기술)
- [가상 머신과의 차이](#가상-머신과의-차이)
- [컨테이너의 장점](#컨테이너의-장점)
- [한계와 주의점](#한계와-주의점)
- [적합한 사용 사례](#적합한-사용-사례)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 컨테이너란

**컨테이너(Container)** 는 애플리케이션과 실행에 필요한 파일, 라이브러리, 설정을 하나의 격리된 실행 단위로 묶어 배포하는 방식입니다. Docker 문서 표현을 빌리면, 컨테이너는 애플리케이션 컴포넌트를 위한 **격리된 프로세스(Isolated Process)** 에 가깝습니다.[^docker-what-is-container]

중요한 점은 컨테이너가 "작은 VM"이 아니라는 것입니다.

- 보통 호스트와 같은 커널을 공유합니다.
- 전체 운영체제를 부팅하지 않고 프로세스 단위로 실행됩니다.
- 같은 이미지를 개발, 테스트, 운영에 일관되게 배포하기 좋습니다.

그래서 컨테이너는 **환경 일관성, 배포 속도, 확장 편의성** 측면에서 강합니다.

이 문서는 **컨테이너가 격리되고 실행되는 원리**를 다룹니다. 여러 컨테이너를 배포하고 확장하는 오케스트레이션은 [Kubernetes](kubernetes.md) 문서에서 다룹니다.

---

## 이미지, 컨테이너, 런타임

컨테이너를 설명할 때 이 세 가지를 구분해야 합니다.

- **이미지(Image):** 컨테이너를 만들기 위한 읽기 전용 템플릿입니다.[^docker-what-is-docker]
- **컨테이너(Container):** 이미지를 실제로 실행한 인스턴스입니다.[^docker-what-is-docker]
- **런타임(Runtime):** 이미지를 받아 실제 프로세스를 실행하는 계층입니다. OCI 런타임 스펙은 이런 저수준 런타임의 동작 인터페이스를 정의합니다.[^oci-runtime]

예를 들어 실무에서는 대략 이런 흐름입니다.

1. Dockerfile로 이미지 생성
2. 레지스트리에 업로드
3. containerd 같은 런타임이 이미지를 받아 실행
4. Kubernetes가 여러 컨테이너를 스케줄링하고 관리

**"Docker와 containerd, runc는 무슨 관계인가요?"** 서로 다른 계층을 맡습니다.

- **containerd, CRI-O (고수준 런타임):** 이미지 pull, 스냅샷, 컨테이너 생명주기를 관리합니다.
- **runc (저수준 런타임):** OCI 런타임 스펙에 따라 namespaces와 cgroups를 설정하고 실제 프로세스를 띄웁니다.
- **Kubernetes:** kubelet이 CRI(Container Runtime Interface)로 containerd나 CRI-O를 호출합니다. Docker Engine 전용 연결 계층(dockershim)은 Kubernetes 1.24에서 제거되었지만, Docker로 빌드한 이미지는 OCI 이미지라서 그대로 실행됩니다.[^k8s-dockershim]

---

## 컨테이너가 동작하는 핵심 기술

컨테이너는 주로 리눅스 커널 기능 위에 올라갑니다.

- **Namespaces:** 프로세스, 네트워크, 마운트 같은 자원을 서로 격리합니다.[^linux-namespaces]
- **cgroups:** CPU, 메모리 같은 자원 사용량을 제한하고 제어합니다. 현재 주요 리눅스 배포판은 단일 계층 구조인 cgroup v2를 기본으로 쓰고, Kubernetes도 cgroup v1 지원을 deprecated 처리했습니다.[^linux-cgroups][^k8s-cgroups]
- **이미지 레이어:** Dockerfile 명령마다 읽기 전용 레이어가 쌓이고, 실행 시 맨 위에 쓰기 가능한 레이어가 붙습니다(overlayfs 기반 copy-on-write). 바뀌지 않은 레이어는 빌드 캐시와 레지스트리 전송에서 재사용됩니다.[^docker-what-is-docker]
- **OCI 표준:** 이미지, 런타임, 배포 규격을 공통 인터페이스로 정리합니다.[^oci-runtime][^oci-home]

컨테이너는 **커널 격리 + 자원 제어 + 표준화된 이미지/런타임 규격**의 조합입니다.

레이어 구조를 알면 빌드 최적화 질문에도 답할 수 있습니다. 자주 바뀌지 않는 의존성 설치를 앞에, 소스 복사를 뒤에 두면 캐시 적중률이 올라가고, multi-stage build로 빌드 도구를 최종 이미지에서 빼면 이미지 크기와 공격 면이 함께 줄어듭니다.

---

## 가상 머신과의 차이

| **항목** | **컨테이너** | **가상 머신** |
| --- | --- | --- |
| 격리 단위 | 프로세스 중심 | OS 전체 |
| 커널 | 호스트와 공유 | 게스트 OS가 자체 커널 보유 |
| 시작 속도 | 빠름 | 상대적으로 느림 |
| 자원 사용량 | 더 가벼움 | 더 무거움 |
| 강한 격리 | 상대적으로 약함 | 더 강한 격리 가능 |

컨테이너가 VM보다 항상 우월한 것은 아닙니다.

- **컨테이너가 유리한 경우:** 마이크로서비스, CI/CD, 빠른 배포, 높은 밀도
- **VM이 유리한 경우:** 커널 격리가 중요하거나, 서로 다른 OS 커널 환경이 필요한 경우

---

## 컨테이너의 장점

- **환경 일관성:** 개발 환경과 운영 환경의 차이를 줄이기 쉽습니다.
- **빠른 배포:** 전체 OS 부팅 없이 애플리케이션 프로세스를 빠르게 띄울 수 있습니다.
- **높은 밀도:** 같은 자원에서 더 많은 워크로드를 실행하기 좋습니다.
- **이식성:** OCI 기반 이미지와 표준 런타임 덕분에 다양한 환경에서 재사용하기 쉽습니다.[^oci-home]
- **오케스트레이션 친화적:** Kubernetes 같은 플랫폼과 잘 맞습니다.

---

## 한계와 주의점

- **VM 수준 격리는 아님:** 커널을 공유하므로 보안 경계가 완전히 같지 않습니다.
- **운영체제 의존성:** 일반적으로 같은 계열 커널 환경을 전제로 합니다.
- **상태 저장 워크로드 난이도:** 데이터 영속성과 볼륨 전략을 함께 설계해야 합니다.
- **이미지 보안:** 최소 베이스 이미지를 쓰고, 비루트 사용자로 실행하고, 이미지 스캔과 digest 고정(`image@sha256:...`)으로 무엇이 배포되는지 확정합니다.
- **시그널 처리:** 컨테이너 안의 메인 프로세스는 PID 1이라 셸 스크립트로 감싸면 SIGTERM이 애플리케이션까지 전달되지 않을 수 있습니다. `exec` 형식으로 실행하거나 경량 init을 두어야 graceful shutdown이 동작합니다.
- **운영 복잡도:** 컨테이너 하나는 단순해도 수십, 수백 개가 되면 네트워크, 서비스 디스커버리, 배포, 관측성이 어려워집니다.

**"커널을 공유해서 격리가 약하다면, 멀티테넌트 환경에서는 어떻게 하나요?"** 격리를 단계적으로 강화합니다.

| **수단** | **무엇을 줄이는가** | **비용** |
| --- | --- | --- |
| 비루트 실행, user namespace(rootless) | 컨테이너 탈출 시 호스트 권한 | 일부 이미지와 볼륨 권한 조정 필요 |
| seccomp, AppArmor/SELinux, capabilities 제거 | 커널에 호출할 수 있는 시스템 콜과 권한 범위 | 프로파일 관리 부담 |
| 샌드박스 런타임 (gVisor, Kata Containers, Firecracker microVM) | 호스트 커널 직접 노출 | 시작 속도와 성능 오버헤드 |

신뢰할 수 없는 코드를 실행하는 환경이라면 샌드박스 런타임이나 VM 경계까지 검토하고, 자사 서비스끼리라면 앞의 두 단계로 충분한 경우가 많습니다.

면접에서는 가볍다는 장점과 함께 **보안 경계와 상태 관리의 한계**까지 같이 말합니다.

---

## 적합한 사용 사례

- **CI/CD:** 빌드와 테스트 환경을 통일하기 좋습니다.
- **마이크로서비스:** 서비스별 독립 배포와 스케일링이 쉬워집니다.
- **배치/잡 실행:** 같은 이미지를 다양한 실행 환경에서 반복 사용하기 좋습니다.
- **클라우드 네이티브 플랫폼:** Kubernetes, ECS 같은 오케스트레이션 환경의 기본 단위가 됩니다.

---

## 면접 포인트

- **컨테이너는 격리된 프로세스 실행 단위에 가깝습니다.**
- **이미지와 컨테이너, 런타임을 구분해서 설명해야 합니다.**
- **컨테이너의 핵심 기술은 namespaces와 cgroups입니다.**
- **컨테이너는 VM보다 가볍지만, 격리 경계도 더 약할 수 있습니다.**
- **배포 속도, 환경 일관성, 오케스트레이션과의 궁합까지 같이 말합니다.**

---

## 참고 자료

[^docker-what-is-container]: [Docker Docs, "What is a container?"](https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-container/)
[^docker-what-is-docker]: [Docker Docs, "What is Docker?"](https://docs.docker.com/engine/docker-overview/)
[^oci-home]: [Open Container Initiative](https://opencontainers.org/)
[^oci-runtime]: [OCI Runtime Specification](https://specs.opencontainers.org/runtime-spec/)
[^linux-namespaces]: [Linux Kernel Docs, "Namespaces"](https://docs.kernel.org/admin-guide/namespaces/index.html)
[^linux-cgroups]: [Linux Kernel Docs, "Control Group v2"](https://docs.kernel.org/admin-guide/cgroup-v2.html)
[^k8s-cgroups]: [Kubernetes Docs, "About cgroup v2"](https://kubernetes.io/docs/concepts/architecture/cgroups/)
[^k8s-dockershim]: [Kubernetes Docs, "Migrating from dockershim"](https://kubernetes.io/docs/tasks/administer-cluster/migrating-from-dockershim/)
