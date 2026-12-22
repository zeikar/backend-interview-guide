---
title: 네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)
description: select와 epoll의 차이, 동기와 비동기, 블로킹과 논블로킹 구분, 이벤트 루프와 요청당 스레드 모델 비교를 네트워크 I/O 면접 답변 흐름으로 설명합니다.
parent: 프로그래밍
nav_order: 10
---

# 네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)

## 목차

- [네트워크 I/O와 이벤트 루프를 왜 묻는가](#네트워크-io와-이벤트-루프를-왜-묻는가)
- [네트워크 I/O의 기본 개념](#네트워크-io의-기본-개념)
- [동기와 비동기, 블로킹과 논블로킹](#동기와-비동기-블로킹과-논블로킹)
- [이벤트 루프란](#이벤트-루프란)
- [멀티플렉싱과 운영체제 지원](#멀티플렉싱과-운영체제-지원)
- [이벤트 루프가 잘 맞는 경우와 한계](#이벤트-루프가-잘-맞는-경우와-한계)
- [백프레셔, 타임아웃, 연결 관리](#백프레셔-타임아웃-연결-관리)
- [코드 예시](#코드-예시)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 네트워크 I/O와 이벤트 루프를 왜 묻는가

네트워크 I/O와 이벤트 루프 질문은 I/O가 많은 서버를 어떤 실행 모델로 다룰지 묻습니다. 보통은 다음을 같이 확인합니다.

- **처리 모델 이해:** 요청이 들어오면 CPU가 일하는지, I/O를 기다리는지 구분할 수 있는가
- **동시성 모델:** 스레드 수를 늘리는 것과 이벤트 루프 기반 처리가 어떻게 다른가
- **병목 판단:** 느린 원인이 계산인지, 네트워크 대기인지 설명할 수 있는가
- **운영 경험:** 타임아웃, 연결 수, 백프레셔(Backpressure) 같은 실제 문제를 아는가

이 문서는 **OS 수준의 I/O 멀티플렉싱과 서버 실행 모델 비교**를 다룹니다. Node.js 이벤트 루프의 단계와 실행 순서는 [JavaScript](javascript.md), goroutine 스케줄러는 [Go](go.md), `asyncio`는 [Python](python.md) 문서가 맡고, 동시성 일반론은 [동시성 (Concurrency)](concurrency.md), CPU/I/O 병목 구분은 [메모리와 실행 모델 (Memory & Execution Model)](memory-execution-model.md)을 기준으로 합니다.
TCP, TLS, HTTP 같은 프로토콜 동작은 [네트워크 기초 (Network Fundamentals)](network-fundamentals.md), 응답 포맷 선택과 직렬화 비용은 [직렬화 (Serialization)](serialization.md)에서 다룹니다.

---

## 네트워크 I/O의 기본 개념

네트워크 I/O는 보통 소켓을 열고, 데이터를 읽고, 쓰는 과정입니다.

이때 중요한 것은 CPU가 네트워크 데이터를 "계산"하는 시간이 아니라, **대부분의 시간을 상대방 응답을 기다리며 보낼 수 있다**는 점입니다.

예를 들어 API 서버는 다음 작업을 자주 합니다.

- 클라이언트 요청 읽기
- DB나 캐시 서버에 질의 보내기
- 외부 API 응답 기다리기
- 응답 직렬화 후 다시 쓰기

이 중 상당수는 계산보다 **대기(waiting)** 가 더 큰 비용입니다. 그래서 네트워크 I/O 모델의 관심사는 "CPU를 어떻게 더 쓰게 할까"보다 **대기 시간을 어떻게 효율적으로 겹칠까**에 있습니다.

---

## 동기와 비동기, 블로킹과 논블로킹

이 네 가지는 면접에서 자주 섞여 나오므로 구분해서 설명합니다.

| **개념** | **질문** | **설명** |
| --- | --- | --- |
| 동기 (Synchronous) | 결과를 언제 받는가 | 호출한 쪽이 결과 흐름을 직접 이어받음 |
| 비동기 (Asynchronous) | 결과를 나중에 어떻게 받는가 | 콜백, Future, Promise, coroutine 등으로 이어받음 |
| 블로킹 (Blocking) | 호출 중에 실행 흐름이 멈추는가 | 완료될 때까지 현재 실행 흐름이 기다림 |
| 논블로킹 (Non-blocking) | 바로 제어를 돌려주는가 | 아직 완료되지 않아도 즉시 반환 가능 |

중요한 점은 **동기/비동기**와 **블로킹/논블로킹**이 같은 축이 아니라는 것입니다.

- 동기 호출도 논블로킹 구조 위에서 만들 수 있습니다.
- 비동기 API를 써도 내부에서 블로킹 작업이 섞이면 전체 효율이 떨어질 수 있습니다.

면접에서는 "`async`면 무조건 빠르다"가 아니라, **I/O 대기를 다른 작업과 겹칠 수 있느냐**로 설명합니다.

---

## 이벤트 루프란

이벤트 루프(Event Loop)는 준비된 작업을 계속 확인하면서 실행 흐름에 넣어 주는 런타임 메커니즘입니다.

핵심 아이디어는 다음과 같습니다.

1. 오래 걸리는 I/O 작업은 운영체제나 런타임에 맡김
2. 현재 실행 흐름은 다른 작업을 계속 처리함
3. I/O 완료 이벤트가 오면 그때 후속 작업을 실행함

이벤트 루프를 설명할 때 자주 같이 나오는 요소는 다음과 같습니다.

- **Call Stack:** 현재 실행 중인 함수 흐름
- **Queue / Task Queue:** 나중에 실행할 작업 대기열
- **Microtask Queue:** Promise 후속 처리처럼 현재 작업 직후에 먼저 비우는 대기열(JavaScript 런타임)
- **Callback / Future / Promise / Coroutine:** 완료 후 이어질 작업 표현
- **Event Loop:** 준비된 작업을 스케줄링하는 루프

JavaScript의 런타임 모델이나 Python의 `asyncio`는 이 개념을 이해하는 데 좋은 예시입니다.[^mdn-event-loop][^python-asyncio]

---

## 멀티플렉싱과 운영체제 지원

이벤트 루프가 많은 연결을 다룰 수 있는 이유는 운영체제의 I/O 멀티플렉싱 지원 덕분입니다.

이런 메커니즘은 "어떤 소켓이 읽기/쓰기 가능 상태가 되었는가"를 한 번에 확인하게 해 줍니다.

**"select와 epoll은 무엇이 다른가요?"** 감시할 소켓을 커널에 알려 주는 방식과 확장성이 다릅니다.

| **메커니즘** | **동작** | **한계** |
| --- | --- | --- |
| `select` | 호출할 때마다 감시할 fd 집합을 커널에 넘기고, 커널과 앱 모두 집합 전체를 훑음 | fd 번호가 `FD_SETSIZE`(1024) 미만이어야 함, 호출당 `O(감시 fd 수)`[^man-select] |
| `poll` | 배열로 fd를 넘겨 개수 제한은 없음 | 여전히 매 호출마다 전체를 넘기고 선형 스캔 |
| `epoll` (Linux), `kqueue` (BSD, macOS) | 관심 fd를 커널에 **한 번 등록**하고, 준비된 fd만 담긴 목록을 돌려받음 | 플랫폼 전용 API, 엣지 트리거 모드는 다 읽지 않으면 이벤트를 놓치기 쉬움[^man-epoll] |

연결이 수만 개인데 실제로 활동하는 연결은 일부일 때, select와 poll은 매번 전체를 훑느라 비용이 연결 수에 비례해 커집니다. epoll과 kqueue는 준비된 것만 받으므로 활동 중인 연결 수에 비례합니다. 이것이 한 서버에서 1만 개 연결을 다루는 C10K 문제의 해법으로 epoll 기반 이벤트 루프가 자리 잡은 이유입니다.

한 단계 더 나가면 **준비 완료(readiness) 모델과 완료(completion) 모델**을 구분합니다.

- **Readiness (epoll, kqueue):** "이제 읽을 수 있다"를 알려 주고, 실제 읽기는 애플리케이션이 합니다.
- **Completion (Windows IOCP, Linux io_uring):** 작업을 커널에 제출하면 커널이 읽기까지 끝내고 "완료됐다"를 알려 줍니다. io_uring은 제출 큐와 완료 큐를 사용자 공간과 공유해 시스템 콜 횟수를 줄입니다.[^man-io-uring]

일반 파일은 epoll로 "준비됨"을 기다리는 의미가 없기 때문에, Node.js는 파일 I/O를 libuv 스레드 풀에서 처리합니다(상세는 [JavaScript](javascript.md) 참고).

그래서 이벤트 루프 기반 서버는 다음 식으로 설명할 수 있습니다.

- 연결마다 스레드를 하나씩 붙이지 않아도 됨
- 준비된 I/O만 골라 처리할 수 있음
- 많은 연결 수를 상대적으로 적은 실행 흐름으로 다룰 수 있음

대신 다음 비용이 따릅니다.

- 콜백 체인이나 비동기 흐름이 복잡해질 수 있음
- 블로킹 코드가 끼면 전체 응답성이 나빠질 수 있음
- CPU 집약적 작업은 별도 분리가 필요할 수 있음

---

## 이벤트 루프가 잘 맞는 경우와 한계

### 잘 맞는 경우

- 동시에 많은 연결을 유지해야 하는 서버
- 외부 API, DB, 캐시 I/O가 많은 서비스
- WebSocket, 채팅, 알림, 스트리밍처럼 대기 시간이 긴 연결

### 한계

- 요청당 CPU 계산량이 큰 서비스
- 압축, 이미지 처리, 암호화처럼 계산이 무거운 작업
- 블로킹 라이브러리를 많이 써야 하는 환경

즉, 이벤트 루프는 "**I/O-bound 동시성**"에 강한 모델입니다. CPU 병목이 크면 이벤트 루프 하나만으로는 해결이 어렵고, 워커 프로세스 분리나 작업 큐 같은 다른 구조가 같이 필요할 수 있습니다.

### 서버 실행 모델 비교

| **모델** | **예시** | **장점** | **한계** |
| --- | --- | --- | --- |
| 요청당 스레드 | 전통적인 서블릿 컨테이너, Gunicorn sync 워커 | 코드가 단순하고 블로킹 라이브러리를 그대로 사용 | 연결 수만큼 스레드 메모리와 전환 비용 증가 |
| 이벤트 루프 | Node.js, `asyncio`, Nginx | 적은 스레드로 많은 연결 처리 | 블로킹 호출 하나가 전체를 멈춤, 비동기 코드 전파 |
| 경량 스레드 + 런타임 poller | Go goroutine, Java 가상 스레드 | 블로킹처럼 쓰는 코드로 이벤트 루프 수준의 확장 | 런타임 동작을 이해해야 튜닝 가능 |

**"Go는 이벤트 루프를 안 쓰나요?"** 런타임 안에 비슷한 구조가 있습니다. netpoller가 epoll/kqueue로 대기하고, 개발자에게는 goroutine 단위의 블로킹 코드로 보이게 합니다.

---

## 백프레셔, 타임아웃, 연결 관리

이벤트 루프를 설명할 때 실무 경험을 드러내려면 단순 구조보다 운영 포인트를 같이 말합니다.

### 백프레셔 (Backpressure)

백프레셔는 두 가지 의미로 쓰이므로 구분해서 설명합니다.

- **현상:** 생산 속도가 소비 속도보다 빨라 큐나 버퍼에 데이터가 계속 쌓이는 상태
- **메커니즘:** 그 상태를 막으려고 소비자가 생산자에게 "천천히 보내라"고 알리는 흐름 제어 신호. TCP 수신 윈도우, Node.js 스트림에서 버퍼가 `highWaterMark`를 넘으면 `write()`가 `false`를 반환하는 것, Reactive Streams의 `request(n)`이 대표 예입니다.[^node-backpressure]

현상이 생기는 전형적인 경우는 다음과 같습니다.

- 요청은 계속 들어오는데 처리 속도가 못 따라감
- 읽기는 빠른데 쓰기가 느려 버퍼가 커짐
- 메시지를 소비하는 속도보다 발행 속도가 빠름

이런 상황에서는 무한 버퍼링보다 **흐름 제어 신호, 속도 제한, 큐 길이 제한, 드롭 정책**을 같이 봐야 합니다. 시스템 경계에서의 완충 정책은 [레이트 리미팅 (Rate Limiting)](../system-design/rate-limiting.md)과 연결됩니다.

### 타임아웃

네트워크 I/O는 연결 수립(connect), 읽기(read), 쓰기(write), 전체 요청 단위로 각각 상한을 둡니다. 이벤트 루프에서는 기다리는 작업이 스레드를 잡지 않더라도 연결, 메모리, 커넥션 풀 슬롯은 계속 점유하므로 타임아웃이 필요합니다. 타임아웃 예산을 호출 단계별로 나누는 방법은 [복원력 패턴 (Resilience Patterns)](../system-design/resilience-patterns.md), 예외로 감싸 전파하는 방법은 [에러 처리와 디버깅 (Error Handling and Debugging)](error-handling-and-debugging.md)에서 다룹니다.

### 연결 관리

- **keep-alive:** 연결을 재사용해 TCP/TLS 핸드셰이크 비용을 줄이되, 유휴 연결 상한을 둡니다.
- **커넥션 풀 (Connection Pool) 크기:** 리틀의 법칙(동시 사용 수 ≈ 초당 요청 수 × 평균 점유 시간)으로 추정합니다. 초당 200건이 커넥션을 평균 50ms 쓰면 동시에 약 10개가 필요하므로, 여유를 더해 잡고 DB 쪽 최대 연결 수를 넘지 않게 합니다.
- **연결 점유:** 한 클라이언트가 너무 오래 연결을 점유하지 않도록 유휴 타임아웃을 둡니다.

이벤트 루프로 대기를 효율화하는 만큼 **타임아웃, 큐, 백프레셔 관리가 중요합니다**.

---

## 코드 예시

아래 예시는 여러 하위 서비스를 동시에 호출하면서 전체 요청에 타임아웃을 두고, 시간이 넘으면 남은 작업을 모두 취소하는 패턴입니다. Python 3.11 이상이 필요합니다.[^python-asyncio-task]

```python
import asyncio


async def fetch_service(name: str, delay: float) -> str:
    await asyncio.sleep(delay)  # 네트워크 대기라고 가정
    return f"{name}:ok"


async def main() -> None:
    try:
        async with asyncio.timeout(0.3):  # 전체 요청의 타임아웃 예산
            async with asyncio.TaskGroup() as tg:
                user = tg.create_task(fetch_service("user-api", 0.1))
                billing = tg.create_task(fetch_service("billing-api", 0.2))
                inventory = tg.create_task(fetch_service("inventory-api", 1.0))
        print(user.result(), billing.result(), inventory.result())
    except TimeoutError:
        print("timeout, inventory cancelled:", inventory.cancelled())


asyncio.run(main())  # timeout, inventory cancelled: True
```

이 예시에서 중요한 포인트는 다음과 같습니다.

- 세 호출의 대기 시간이 겹치므로 전체 시간은 합이 아니라 가장 느린 호출 근처가 되고, 그 상한을 타임아웃이 정합니다.
- `asyncio.timeout()`은 기다림에 상한을 두고, `TaskGroup`은 타임아웃이나 하위 작업 실패 시 나머지 작업을 취소해 자원이 새지 않게 합니다.
- 이 모델은 I/O에는 잘 맞지만, CPU 집약적 계산을 빠르게 만드는 모델은 아닙니다.

---

## 면접 포인트

- **네트워크 I/O의 핵심은 CPU 계산보다 대기 시간이 크다는 점입니다.**
- **동기/비동기와 블로킹/논블로킹은 다른 축이므로 구분해서 설명해야 합니다.**
- **select는 fd 1024개 제한과 매 호출 전체 스캔 비용이 있고, epoll과 kqueue는 한 번 등록한 뒤 준비된 fd만 받아 연결 수가 많아도 확장됩니다.**
- **epoll/kqueue는 준비 완료(readiness) 모델, IOCP/io_uring은 완료(completion) 모델입니다.**
- **이벤트 루프는 많은 연결을 적은 실행 흐름으로 다루지만, CPU 집약적 작업이나 블로킹 코드에는 약합니다.**
- **실무 답변에서는 백프레셔, 타임아웃, 커넥션 풀 크기 같은 운영 포인트를 같이 말합니다.**

---

## 참고 자료

[^mdn-event-loop]: [MDN Web Docs, "JavaScript execution model"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Execution_model)
[^python-asyncio]: [Python Documentation, "`asyncio` — Asynchronous I/O"](https://docs.python.org/3/library/asyncio.html)
[^python-asyncio-task]: [Python Documentation, "Coroutines and Tasks"](https://docs.python.org/3/library/asyncio-task.html)
[^man-select]: [Linux man-pages, "select(2)"](https://man7.org/linux/man-pages/man2/select.2.html)
[^man-epoll]: [Linux man-pages, "epoll(7)"](https://man7.org/linux/man-pages/man7/epoll.7.html)
[^man-io-uring]: [Linux man-pages, "io_uring(7)"](https://man7.org/linux/man-pages/man7/io_uring.7.html)
[^node-backpressure]: [Node.js, "Backpressuring in Streams"](https://nodejs.org/learn/modules/backpressuring-in-streams)
