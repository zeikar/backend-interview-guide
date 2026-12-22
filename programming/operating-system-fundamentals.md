---
title: 운영체제 기초 (Operating System Fundamentals)
description: 스레드를 늘려도 빨라지지 않는 이유, 가상 메모리와 OOM, Kafka가 디스크를 쓰는데도 빠른 이유, Too many open files의 원인을 운영체제 면접 답변 흐름으로 설명합니다.
parent: 프로그래밍
nav_order: 7
---

# 운영체제 기초 (Operating System Fundamentals)

## 목차

- [운영체제 기초를 왜 묻는가](#운영체제-기초를-왜-묻는가)
- [시스템 콜과 컨텍스트 스위칭](#시스템-콜과-컨텍스트-스위칭)
  - [스레드를 늘려도 왜 빨라지지 않나요](#스레드를-늘려도-왜-빨라지지-않나요)
  - [CPU 사용률이 낮은데 왜 느린가요](#cpu-사용률이-낮은데-왜-느린가요)
- [가상 메모리](#가상-메모리)
  - [페이지 폴트와 스왑](#페이지-폴트와-스왑)
  - [메모리가 부족하면 어떻게 되나요](#메모리가-부족하면-어떻게-되나요)
- [페이지 캐시와 디스크 쓰기](#페이지-캐시와-디스크-쓰기)
  - [write가 성공하면 디스크에 저장된 건가요](#write가-성공하면-디스크에-저장된-건가요)
  - [Kafka는 디스크를 쓰는데 왜 빠른가요](#kafka는-디스크를-쓰는데-왜-빠른가요)
- [파일 디스크립터](#파일-디스크립터)
- [서버가 느릴 때 확인하는 순서](#서버가-느릴-때-확인하는-순서)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 운영체제 기초를 왜 묻는가

경력 면접에서 운영체제 질문은 "프로세스와 스레드의 차이"로 시작해 운영 중에 겪는 문제로 이어집니다. 면접관은 보통 다음을 확인합니다.

- **비용 감각:** 스레드, 시스템 콜, 디스크 쓰기에 어떤 비용이 드는지 아는가
- **동작 원리:** Kafka, Redis, 데이터베이스의 성능 특성을 커널 동작으로 설명할 수 있는가
- **장애 분석:** CPU, 메모리, 디스크, 파일 디스크립터 중 무엇이 부족한지 구분할 수 있는가

이 문서는 **애플리케이션 아래에서 Linux 커널이 자원을 나누는 방식**을 다룹니다. 프로세스와 스레드의 비교, 락과 데드락은 [동시성 (Concurrency)](concurrency.md), 스택과 힙, 가비지 컬렉션은 [메모리와 실행 모델 (Memory & Execution Model)](memory-execution-model.md), `epoll`과 서버 실행 모델은 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md), namespaces와 cgroups로 격리하는 방식은 [컨테이너 (Container)](../cloud/container.md)에서 다룹니다.

---

## 시스템 콜과 컨텍스트 스위칭

애플리케이션은 파일이나 네트워크를 직접 다루지 못하고 **시스템 콜(System Call)** 로 커널에 요청합니다. 이때 CPU는 사용자 모드에서 커널 모드로 전환합니다. 이 모드 전환은 실행할 스레드나 프로세스를 바꾸는 것과 비용이 다르므로 구분해서 설명합니다.

| **전환** | **바뀌는 것** | **비용** |
| --- | --- | --- |
| 시스템 콜 | 실행 모드만 바뀌고 같은 스레드가 계속 실행 | 가장 작음. 일반 함수 호출보다는 큼 |
| 같은 프로세스의 스레드 전환 | 레지스터, 스택 | 중간. 주소 공간은 그대로 |
| 프로세스 전환 | 레지스터, 스택, 주소 공간 | 가장 큼. 주소 변환 캐시(TLB)의 효율도 떨어짐 |

**컨텍스트 스위칭(Context Switching)** 은 CPU 코어가 실행 중이던 스레드의 상태를 저장하고 다른 스레드의 상태를 불러오는 작업입니다. 저장하고 불러오는 시간보다, 전환한 뒤 **CPU 캐시에 필요한 데이터가 없어 느려지는 간접 비용**이 더 클 때가 많습니다.

전환이 일어나는 이유는 두 가지입니다.

- **자발적 전환:** I/O나 락을 기다리느라 스스로 CPU를 내놓습니다. 많으면 I/O 대기나 락 경합을 의심합니다.
- **비자발적 전환:** 스케줄러가 다른 스레드를 실행하려고 CPU를 회수합니다. 많으면 코어보다 실행할 스레드가 많은 상태를 의심합니다.

`pidstat -wt`는 스레드별로 두 값을 `cswch/s`와 `nvcswch/s`로 나눠 보여 줍니다.[^man-pidstat] `-t`를 빼면 메인 스레드의 값만 나와 워커 스레드의 전환을 놓칩니다.

### 스레드를 늘려도 왜 빨라지지 않나요

스레드가 무엇을 하느라 시간을 쓰는지에 따라 답이 달라집니다.

- **CPU 작업:** 동시에 실행되는 스레드는 코어 수를 넘지 못합니다. 코어보다 많이 늘리면 전환 비용만 커집니다.
- **I/O 작업:** 기다리는 동안 다른 스레드가 CPU를 쓰므로 스레드를 코어 수보다 많이 늘려도 효과가 있습니다. 다만 **다음 병목에 걸리면** 더 빨라지지 않습니다. 스레드가 200개여도 DB 커넥션이 10개라면, DB를 쓰는 요청은 한 번에 10개만 처리되고 나머지는 커넥션을 기다립니다.

I/O가 섞인 작업의 스레드 수는 다음 식으로 첫 값을 잡고 부하 테스트로 조정합니다.

> 스레드 수 ≈ 코어 수 × (1 + 대기 시간 ÷ 계산 시간)

8코어 서버에서 요청 하나가 계산에 10ms, 대기에 90ms를 쓴다면 약 80개입니다. 이보다 스레드가 많으면 메모리 사용량과 락 경합이 늘고, 하위 서비스에 부하가 더 몰립니다.

커넥션 풀도 마찬가지입니다. HikariCP 문서는 DB 커넥션 수를 `코어 수 × 2 + 디스크 수`에서 시작해 조정하라고 안내합니다.[^hikari-pool] 여기서 코어 수는 애플리케이션 서버가 아닌 **DB 서버** 기준이고, 디스크 수는 데이터가 대부분 캐시에 있으면 0으로 봅니다. SSD에서 검증된 식은 아니므로 부하 테스트로 확인합니다. 애플리케이션 인스턴스가 여러 대면 모든 풀의 합으로 계산합니다. 이 식은 DB가 감당할 수 있는 수를 추정하고, [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md#연결-관리)의 리틀의 법칙은 애플리케이션에 필요한 수를 추정합니다.

goroutine이나 가상 스레드는 네트워크 I/O를 기다리는 동안 OS 스레드를 점유하지 않습니다. 그래서 대기가 많은 작업이라면 OS 스레드만 쓸 때보다 동시에 처리할 수 있는 수가 훨씬 많습니다. 그래도 CPU 코어나 DB 커넥션의 한도는 그대로입니다. goroutine의 동작 방식은 [Go](go.md) 문서에서 다룹니다.

### CPU 사용률이 낮은데 왜 느린가요

먼저 I/O나 락, 커넥션 풀을 기다리는지 확인합니다. 컨테이너라면 **CPU 스로틀링(Throttling)** 도 확인합니다.

CPU limit은 정해진 주기마다 쓸 수 있는 CPU 시간을 제한합니다. cgroup의 기본 주기는 100ms입니다.[^cgroup-v2] limit이 1코어면 한 주기에 **모든 스레드를 합쳐 CPU 시간 100ms**를 쓸 수 있는데, 스레드 8개가 코어 8개에서 동시에 돌면 이 시간을 12.5ms 만에 다 씁니다. 그러면 남은 87.5ms 동안 컨테이너 전체가 멈춥니다. 1분 평균 사용률은 낮은데 p99 지연만 튀는 이유입니다.

`cpu.stat`의 `nr_throttled`가 늘고 있는지로 확인합니다.[^sched-bwc] 대응으로는 런타임의 스레드 수를 limit에 맞추거나 limit을 조정합니다.

---

## 가상 메모리

**가상 메모리(Virtual Memory)** 는 프로세스마다 독립된 주소 공간을 주고, 실제 물리 메모리와의 연결은 커널과 CPU가 맡는 방식입니다. 메모리를 보통 4KB 크기의 **페이지** 단위로 나누고, 가상 주소와 물리 주소의 대응을 페이지 테이블에 기록합니다.

- **격리:** 다른 프로세스의 메모리를 직접 읽거나 쓸 수 없습니다.
- **지연 할당:** 메모리를 요청해도 실제로 접근하기 전까지는 물리 메모리를 쓰지 않습니다.
- **공유:** 여러 프로세스가 같은 물리 페이지를 함께 쓸 수 있습니다. 공유 라이브러리와 `fork()`가 대표적입니다.

지연 할당 때문에 요청한 크기와 실제 사용량이 다르므로, 메모리 사용량을 볼 때는 주소 공간의 크기인 **VSZ**보다 실제로 물리 메모리에 올라온 크기인 **RSS**를 봅니다. 스레드를 만들면 스택용으로 수 MB의 주소 공간을 예약하지만, 물리 메모리는 실제로 접근한 페이지만큼만 씁니다.

**"`fork()`하면 메모리가 두 배로 필요한가요?"** 바로 두 배가 되지는 않습니다. 부모와 자식이 같은 페이지를 공유하다가, 한쪽이 수정하는 페이지만 복사합니다. 이것이 **Copy-on-Write**입니다.[^man-fork] 다만 `fork()` 이후 수정이 많으면 복사되는 페이지가 늘어 메모리 사용량이 크게 뜁니다. [Redis](../database/redis.md)가 스냅샷을 만드는 동안 메모리 여유가 필요한 이유입니다.

### 페이지 폴트와 스왑

접근한 페이지가 아직 물리 메모리에 연결되지 않았으면 **페이지 폴트(Page Fault)** 가 발생하고 커널이 처리합니다.

- **Minor fault:** 디스크를 읽지 않고 처리합니다. 새로 할당한 메모리에 처음 접근할 때가 대표적이며 정상적인 동작입니다.
- **Major fault:** 디스크에서 페이지를 읽어야 합니다. 메모리 접근이 디스크 접근으로 바뀌므로 훨씬 느립니다.

메모리가 부족하면 커널은 잘 쓰지 않는 페이지를 디스크의 스왑 공간으로 내보냅니다. 내보낸 페이지를 자주 다시 읽어야 하면 서버가 살아 있어도 지연이 크게 늘어납니다. `vmstat`의 `si`, `so`가 계속 0보다 크면 이 상태를 의심합니다.[^man-vmstat] 스왑을 끈 서버(Kubernetes 노드는 보통 스왑을 끕니다)에서는 두 값이 항상 0이므로 `available` 메모리와 OOM 기록으로 판단합니다.

### 메모리가 부족하면 어떻게 되나요

Linux는 기본 설정에서 물리 메모리보다 많은 할당을 허용할 수 있습니다. 프로세스가 요청한 메모리를 실제로 전부 쓰는 일은 드물다고 가정하기 때문입니다. 실제로 쓰는 양이 한도에 이르고 더 회수할 메모리도 없으면 **OOM Killer**가 프로세스를 강제로 종료합니다.

컨테이너에서는 노드에 메모리가 남아 있어도 **컨테이너의 메모리 한도**를 넘으면 종료됩니다.[^cgroup-v2] Kubernetes에서는 `OOMKilled`와 종료 코드 137로 나타납니다.[^k8s-resources] 137은 128에 `SIGKILL`의 번호 9를 더한 값입니다. 정상 종료가 늦어져 강제로 종료됐을 때도 137이 나오므로, 종료 사유가 `OOMKilled`인지 함께 확인합니다. `SIGKILL`은 프로세스가 가로챌 수 없으므로[^man-signal] 애플리케이션 로그에 아무 기록도 남지 않을 수 있습니다. 로그 없이 재시작됐다면 종료 사유와 커널 로그(`dmesg`)를 확인합니다.

GC 언어의 힙 상한을 컨테이너 한도에 맞추는 방법은 [메모리와 실행 모델 (Memory & Execution Model)](memory-execution-model.md)에서 다룹니다.

---

## 페이지 캐시와 디스크 쓰기

커널은 디스크에서 읽거나 디스크에 쓸 데이터를 메모리에 보관합니다. 이것이 **페이지 캐시(Page Cache)** 입니다. 같은 파일을 다시 읽으면 디스크에 가지 않고 메모리에서 돌려줍니다.

**"서버의 남은 메모리가 거의 없는데 문제인가요?"** 이것만으로는 알 수 없습니다. 커널은 남는 메모리를 페이지 캐시로 쓰고, 애플리케이션이 메모리를 요구하면 대부분 회수합니다. `free` 명령에서는 `free` 열보다, 스왑 없이 새로 쓸 수 있는 양을 추정한 `available` 열을 봅니다.[^man-free]

### write가 성공하면 디스크에 저장된 건가요

보통은 아닙니다. 일반적인 `write()`는 데이터를 페이지 캐시에 복사하고 성공을 돌려줍니다.[^man-write] 디스크에는 커널이 나중에 씁니다. 이 상태에서 프로세스만 죽으면 데이터가 남지만, **서버의 전원이 꺼지면 사라질 수 있습니다.**

디스크 기록까지 마쳐야 한다면 `fsync()`를 호출해 장치가 완료를 알릴 때까지 기다립니다.[^man-fsync] 그만큼 느리므로 속도와 내구성 중 어디에 무게를 둘지는 시스템마다 다릅니다.

| **시스템** | **기본 방식** | **얻는 것과 감수하는 것** |
| --- | --- | --- |
| 관계형 데이터베이스 | 커밋할 때 로그를 `fsync` | 내구성을 얻고 커밋 지연을 감수. 여러 커밋을 묶어 비용을 줄임 |
| Redis AOF | 1초마다 `fsync` | 처리량을 얻고 약 1초의 유실을 감수 |
| Kafka | 디스크 기록은 커널에 맡기고 여러 브로커에 복제 | 처리량을 얻고, 내구성은 복제로 확보 |

데이터베이스 커밋과 내구성은 [데이터베이스 트랜잭션과 일관성 (Database Transactions and Consistency)](../database/transaction.md), Kafka의 `acks`와 복제는 [Kafka (Apache Kafka)](../cloud/kafka.md)에서 다룹니다.

### Kafka는 디스크를 쓰는데 왜 빠른가요

세 가지로 답합니다.[^kafka-design]

1. **순차 접근:** 로그 끝에 이어 쓰고 순서대로 읽습니다. 임의 위치를 오가는 접근보다 훨씬 빠르고, 커널이 다음 데이터를 미리 읽어 두기에도 유리합니다.
2. **페이지 캐시:** 메시지를 JVM 힙에 따로 캐시하지 않고 커널에 맡깁니다. 최신 메시지를 바로 읽는 consumer는 대부분 메모리에서 데이터를 받습니다.
3. **제로 카피(Zero-Copy):** `sendfile()`로 페이지 캐시의 데이터를 애플리케이션 메모리에 복사하지 않고 소켓으로 보냅니다.

| **방식** | **데이터가 지나는 곳** |
| --- | --- |
| `read()` + `write()` | 페이지 캐시 → 애플리케이션 버퍼 → 소켓 버퍼 → 네트워크 카드 |
| `sendfile()` | 페이지 캐시 → 네트워크 카드 (데이터가 사용자 공간을 거치지 않음)[^man-sendfile] |

꼬리질문으로는 이 장점이 **언제 사라지는지**를 묻습니다.

- **TLS를 켰을 때:** 보내기 전에 애플리케이션이 데이터를 암호화해야 하므로 Kafka는 `sendfile()`을 쓰지 않습니다.[^kafka-design]
- **오래된 메시지를 읽을 때:** 크게 밀린 consumer나 재처리 작업은 페이지 캐시에 없는 데이터를 디스크에서 읽습니다. 이때 디스크 부하가 늘고 다른 데이터가 캐시에서 밀려나 정상 consumer까지 느려질 수 있습니다.

**"그럼 데이터베이스도 페이지 캐시에 맡기면 되지 않나요?"** 데이터베이스는 어떤 페이지를 메모리에 남기고 언제 디스크에 쓸지 직접 정하려고 자체 버퍼 풀을 둡니다. 페이지 캐시를 함께 쓸지는 제품마다 다릅니다. MySQL InnoDB는 보통 `O_DIRECT`로 데이터 파일의 페이지 캐시를 우회하고,[^mysql-flush] PostgreSQL은 자체 버퍼와 페이지 캐시를 함께 씁니다.[^pg-shared-buffers] 그래서 버퍼 풀 크기의 권장값도 다릅니다.

---

## 파일 디스크립터

**파일 디스크립터(File Descriptor, fd)** 는 프로세스가 연 파일을 가리키는 번호입니다. Linux에서는 소켓과 파이프도 fd로 다루므로, 클라이언트 연결과 DB 연결도 하나당 fd를 하나씩 씁니다.

**"`Too many open files`는 왜 나나요?"** 프로세스가 열 수 있는 fd 수(`RLIMIT_NOFILE`)를 다 썼다는 뜻입니다.[^man-getrlimit] 원인은 두 가지입니다.

- **한도가 낮음:** 동시 연결 수에 비해 한도가 낮습니다. 이때는 fd 수가 트래픽에 따라 오르내립니다.
- **누수:** 파일이나 소켓을 닫지 않습니다. 트래픽이 줄어도 fd 수가 **내려오지 않고** 시간이 지날수록 쌓입니다. 상대가 끊은 소켓을 닫지 않았다면 `CLOSE_WAIT` 연결도 함께 쌓입니다. 이 상태는 [네트워크 기초 (Network Fundamentals)](network-fundamentals.md#time_wait과-close_wait)에서 다룹니다.

fd가 바닥나면 파일뿐 아니라 새 연결도 열지 못하므로, DB 접속 실패나 요청 거부처럼 관계없어 보이는 오류가 함께 나타납니다. 한도를 올리기 전에 추세를 보고 누수인지 확인합니다. 누수라면 한도를 올려도 장애가 늦춰질 뿐입니다.

아래 예시는 한도를 낮춰 누수를 재현하고, `with`로 닫으면 문제가 없다는 것을 보여 줍니다. Linux와 macOS에서 실행됩니다.

```python
import resource

# 재현하기 쉽도록 이 프로세스의 fd 한도를 낮춤
_, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
resource.setrlimit(resource.RLIMIT_NOFILE, (64, hard))

leaked = []
try:
    while True:
        leaked.append(open("/dev/null"))  # 닫지 않고 계속 보관
except OSError as e:
    print(e)  # [Errno 24] Too many open files: '/dev/null'

for f in leaked:
    f.close()

for _ in range(10_000):
    with open("/dev/null"):  # 블록을 나갈 때 닫히므로 한도에 걸리지 않음
        pass
print("ok")
```

---

## 서버가 느릴 때 확인하는 순서

도구 이름을 나열하기보다 **어떤 자원이 부족한지 좁히는 순서**로 설명합니다.

| **확인할 것** | **명령** | **해석** |
| --- | --- | --- |
| CPU가 부족한가 | `vmstat 1`의 `r` | 코어 수보다 계속 크면 CPU를 기다리는 작업이 있음 |
| 디스크를 기다리는가 | `vmstat 1`의 `b`, `wa` | 높으면 `iostat -x 1`로 디스크별 지연을 확인 |
| 메모리가 부족한가 | `free -m`의 `available`, `vmstat 1`의 `si`, `so` | `available`이 적거나 스왑이 계속 일어나면 메모리 부족 |
| 전환이 너무 많은가 | `pidstat -wt -p <PID> 1` | 비자발적 전환이 많으면 스레드 수를 점검 |
| fd가 새는가 | `/proc/<PID>/fd`의 항목 수 | 트래픽이 줄어도 내려오지 않고 계속 쌓이면 누수 |
| 컨테이너 한도에 걸렸는가 | `cpu.stat`, 종료 사유 | 스로틀링, `OOMKilled` 확인 |

**"로드 애버리지는 높은데 CPU 사용률은 낮습니다."** Linux의 로드 애버리지에는 실행을 기다리는 작업뿐 아니라 **디스크 I/O를 기다리는 작업(D 상태)도 포함됩니다.**[^man-loadavg] 이 경우에는 CPU를 늘리기 전에 디스크나 네트워크 스토리지의 지연부터 확인합니다.

서버 자원에 여유가 있다면 애플리케이션의 락, 커넥션 풀, 외부 호출을 확인합니다. 네트워크의 어느 구간이 문제인지 좁히는 방법은 [네트워크 기초 (Network Fundamentals)](network-fundamentals.md#느리거나-실패할-때-구간-좁히기)에서 다룹니다.

---

## 면접 포인트

- **CPU 작업은 스레드를 코어 수보다 늘려도 빨라지지 않고, I/O 작업은 커넥션 풀 같은 다음 병목에 걸릴 때까지만 빨라집니다.**
- **컨텍스트 스위칭의 비용을 설명할 때는 상태를 저장하고 불러오는 시간뿐 아니라, 전환 후 CPU 캐시 효율이 떨어지는 간접 비용도 말합니다.**
- **평균 CPU 사용률이 낮은데 p99만 튀면 컨테이너의 CPU 스로틀링을 확인합니다.**
- **`free`가 적은 것은 정상일 수 있습니다. 메모리 부족은 `available`과 스왑, OOM 기록으로 판단합니다.**
- **`write()`의 성공은 디스크 저장을 보장하지 않으며, 내구성이 필요하면 `fsync()`나 복제의 비용을 감수합니다.**
- **Kafka가 빠른 이유는 순차 접근, 페이지 캐시, 제로 카피로 답하고, TLS를 켜거나 오래된 메시지를 읽으면 장점이 줄어든다는 점까지 말합니다.**
- **`Too many open files`는 한도를 올리기 전에 fd 수의 추세로 누수인지 확인합니다.**

---

## 참고 자료

[^man-pidstat]: [Linux man-pages, "pidstat(1)"](https://man7.org/linux/man-pages/man1/pidstat.1.html)
[^hikari-pool]: [HikariCP Wiki, "About Pool Sizing"](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing)
[^cgroup-v2]: [Linux Kernel Documentation, "Control Group v2"](https://docs.kernel.org/admin-guide/cgroup-v2.html)
[^sched-bwc]: [Linux Kernel Documentation, "CFS Bandwidth Control"](https://docs.kernel.org/scheduler/sched-bwc.html)
[^man-fork]: [Linux man-pages, "fork(2)"](https://man7.org/linux/man-pages/man2/fork.2.html)
[^man-vmstat]: [Linux man-pages, "vmstat(8)"](https://man7.org/linux/man-pages/man8/vmstat.8.html)
[^k8s-resources]: [Kubernetes Docs, "Resource Management for Pods and Containers"](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
[^man-signal]: [Linux man-pages, "signal(7)"](https://man7.org/linux/man-pages/man7/signal.7.html)
[^man-free]: [Linux man-pages, "free(1)"](https://man7.org/linux/man-pages/man1/free.1.html)
[^man-write]: [Linux man-pages, "write(2)"](https://man7.org/linux/man-pages/man2/write.2.html)
[^man-fsync]: [Linux man-pages, "fsync(2)"](https://man7.org/linux/man-pages/man2/fsync.2.html)
[^kafka-design]: [Apache Kafka Documentation, "Design"](https://kafka.apache.org/42/design/design/)
[^man-sendfile]: [Linux man-pages, "sendfile(2)"](https://man7.org/linux/man-pages/man2/sendfile.2.html)
[^mysql-flush]: [MySQL Reference Manual, "InnoDB Startup Options and System Variables", `innodb_flush_method`](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html)
[^pg-shared-buffers]: [PostgreSQL Documentation, "Resource Consumption", `shared_buffers`](https://www.postgresql.org/docs/current/runtime-config-resource.html)
[^man-getrlimit]: [Linux man-pages, "getrlimit(2)"](https://man7.org/linux/man-pages/man2/getrlimit.2.html)
[^man-loadavg]: [Linux man-pages, "proc_loadavg(5)"](https://man7.org/linux/man-pages/man5/proc_loadavg.5.html)
