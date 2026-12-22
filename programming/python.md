---
title: Python
description: Python 면접의 GIL 질문에 free-threaded 빌드까지 넣어 답하는 법, asyncio와 멀티프로세싱 선택 기준, Gunicorn과 Uvicorn 워커 모델을 짚습니다.
parent: 프로그래밍
nav_order: 3
---

# Python

## 목차

- [Python이란](#python이란)
- [백엔드에서 Python이 많이 쓰이는 이유](#백엔드에서-python이-많이-쓰이는-이유)
- [GIL과 동시성](#gil과-동시성)
- [비동기 처리와 asyncio](#비동기-처리와-asyncio)
- [장점과 주의점](#장점과-주의점)
- [코드 예시](#코드-예시)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## Python이란

**Python** 은 문법이 간결하고 표현력이 높은 범용 프로그래밍 언어입니다.

백엔드 면접에서는 보통 다음 특징을 중심으로 설명합니다.

- **가독성:** 문법이 비교적 단순해서 비즈니스 로직을 빠르게 표현하기 좋습니다.
- **생산성:** 표준 라이브러리와 생태계가 풍부해 개발 속도가 빠른 편입니다.
- **동적 타이핑:** 유연하게 코드를 작성할 수 있지만, 큰 코드베이스에서는 타입 관리가 중요해집니다.
- **멀티 패러다임:** 절차형, 객체지향, 함수형 스타일을 모두 활용할 수 있습니다.

실무 관점에서는 빠른 개발 속도와 함께 타입 힌트와 테스트로 유지보수성을 보강하는 흐름까지 설명합니다.

이 문서는 **GIL과 asyncio를 중심으로 한 동시성 선택 기준**을 다룹니다. 동시성 일반론은 [동시성 (Concurrency)](concurrency.md) 문서에서 다룹니다.

---

## 백엔드에서 Python이 많이 쓰이는 이유

Python이 백엔드에서 자주 선택되는 이유는 다음과 같습니다.

- **빠른 제품 개발:** MVP, 내부 도구, API 서버를 빠르게 만들기 좋습니다.
- **풍부한 생태계:** Django, FastAPI, Flask 같은 웹 프레임워크가 잘 갖춰져 있습니다.
- **데이터 영역과의 연결:** 배치, 데이터 처리, 머신러닝 파이프라인과 붙이기 쉽습니다.
- **자동화 친화성:** 운영 스크립트, 백오피스, 배치 작업과 잘 맞습니다.

특히 백엔드에서는 "웹 API + 배치 + 데이터 파이프라인"을 한 언어로 묶기 쉬운 점이 강점으로 자주 언급됩니다.

다만 모든 서비스에 무조건 최적이라는 뜻은 아닙니다.

- CPU 계산이 아주 무거운 서비스
- 극단적인 저지연이 중요한 서비스
- 스레드 기반 병렬 계산이 핵심인 워크로드

이런 경우에는 다른 언어나 아키텍처 분리가 더 맞을 수 있습니다.

---

## GIL과 동시성

Python 면접에서 가장 자주 나오는 주제 중 하나가 GIL(Global Interpreter Lock)입니다.

먼저 GIL은 **Python 언어 전체의 규칙**이 아니라 대표 구현체인 **CPython의 실행 특성**이라는 점부터 짚습니다.[^python-threading]

기본(GIL) 빌드의 CPython에서는 **하나의 인터프리터 안에서** 한 번에 하나의 스레드만 Python 바이트코드를 실행합니다.[^python-threading] 그래서 바로 이어지는 포인트는 다음과 같습니다.

- **CPU-bound 작업:** 스레드를 많이 늘려도 CPU 코어를 동시에 쓰지 못해 확장에 한계가 있습니다.
- **I/O-bound 작업:** 블로킹 I/O 대기 중에는 GIL을 놓기 때문에 다른 스레드가 실행될 수 있어 여전히 유용합니다.
- **대응 방식:** CPU 집약적 작업은 `multiprocessing`, 워커 프로세스 분리, GIL을 놓고 계산하는 네이티브 확장(NumPy 등)을 검토합니다.

### "GIL이 없어졌다던데요?"에 답하기

최근 면접에서는 이 꼬리질문이 자주 붙습니다. 버전별로 정리하면 다음과 같습니다.

- **3.12, 인터프리터별 GIL:** 한 프로세스 안의 서브인터프리터가 각자 GIL을 가질 수 있게 됐습니다(PEP 684).[^pep684] 3.14부터는 `concurrent.interpreters` 모듈과 `InterpreterPoolExecutor`로 Python 코드에서 직접 쓸 수 있습니다.[^python-314]
- **3.13, free-threaded 빌드 (실험적):** GIL을 끈 별도 빌드가 도입됐습니다(PEP 703).[^python-free-threading]
- **3.14, free-threaded 빌드 공식 지원:** 공식 지원 대상이 됐지만 **선택 사항**이고, 기본 배포판은 여전히 GIL 빌드입니다(PEP 779).[^pep779]

그래서 답은 "기본 빌드에는 아직 GIL이 있고, GIL 없는 빌드를 선택해서 쓸 수 있게 된 단계"입니다. free-threaded 빌드의 트레이드오프도 같이 말해야 합니다.

- **단일 스레드 비용:** 같은 코드를 한 스레드로 돌리면 GIL 빌드보다 느립니다. 공식 문서는 한 자릿수 % 수준의 오버헤드를 안내하며, 버전·플랫폼·워크로드에 따라 달라집니다.[^python-free-threading]
- **확장 모듈 호환성:** free-threading 지원을 표시하지 않은 C 확장을 import하면 GIL이 자동으로 다시 켜질 수 있습니다.[^python-free-threading]
- **스레드 안전성:** GIL이 우연히 가려 주던 경쟁 조건이 드러날 수 있으므로, 공유 상태는 명시적인 락으로 보호해야 합니다.

실행 중인 프로세스에서 GIL이 실제로 꺼져 있는지는 `sys._is_gil_enabled()`로 확인하고, free-threaded 빌드에서도 `PYTHON_GIL` 환경 변수나 `-X gil` 옵션으로 GIL을 다시 켤 수 있습니다.[^python-free-threading]

GIL 질문에는 **어떤 병목에서 스레드 확장이 막히고, 어떤 빌드와 실행 방식으로 그 제약을 피하는가**로 답합니다.

동시성 일반론은 [동시성 (Concurrency)](concurrency.md), CPU/I/O 병목 구분과 메모리 관리는 [메모리와 실행 모델 (Memory & Execution Model)](memory-execution-model.md)을 기준으로 삼습니다. 참고로 CPython은 참조 카운팅으로 대부분의 객체를 즉시 회수하고, 순환 참조는 별도의 순환 GC가 정리합니다.[^python-gc]

---

## 비동기 처리와 asyncio

Python 백엔드에서 동시성을 풀 때는 스레드와 함께 비동기 처리도 봐야 합니다.

`asyncio`는 이벤트 루프 기반으로 많은 I/O 작업을 효율적으로 다루는 표준 비동기 프레임워크입니다.[^python-asyncio]

잘 맞는 경우는 다음과 같습니다.

- 외부 API를 많이 호출하는 서비스
- DB, 캐시, 메시지 브로커와 I/O가 많은 API 서버
- 긴 대기 시간이 있지만 CPU 계산은 크지 않은 작업

장단점은 다음과 같습니다.

- **장점:** 스레드를 많이 늘리지 않고도 많은 I/O를 처리할 수 있습니다.
- **장점:** FastAPI 같은 ASGI 프레임워크와 잘 결합됩니다.
- **단점:** 블로킹 함수(동기 DB 드라이버, `time.sleep`, 무거운 계산)를 섞으면 이벤트 루프 전체가 멈춥니다.
- **단점:** 라이브러리도 비동기를 지원해야 효과가 나고, 호출 흐름 추적이 동기 코드보다 어렵습니다.

면접에서는 "`async/await`를 쓸 수 있다"보다 **I/O-bound 작업이 많아 이벤트 루프가 효율적일 때 선택한다**고 설명합니다. 이벤트 루프와 OS 멀티플렉싱의 원리는 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md)에서 다룹니다.

### 스레드, 프로세스, 비동기 비교

| **방식** | **잘 맞는 경우** | **주의점** |
| --- | --- | --- |
| 스레드 (GIL 빌드) | I/O 작업, 라이브러리 호환성이 중요할 때 | CPU 병렬 실행 한계가 있음 |
| 프로세스 | CPU 집약적 작업, 강한 격리 | 메모리 사용량과 IPC 비용이 큼 |
| 비동기 (`asyncio`) | 많은 동시 I/O, 높은 연결 수 | 블로킹 호출이 섞이면 효과가 줄어듦 |
| 서브인터프리터 (3.14+) | 한 프로세스 안에서 CPU 병렬 실행 | 인터프리터 간 객체를 직접 공유할 수 없고, 서브인터프리터를 지원하지 않는 확장 모듈이 있음 |
| free-threaded 빌드 (3.14+ 선택) | 공유 메모리 기반 CPU 병렬 처리 | 단일 스레드 오버헤드, C 확장 호환성, 명시적 동기화 필요 |

### 웹 서버의 워커 모델

GIL 질문은 "그럼 Python 웹 서버는 요청을 어떻게 동시에 처리하나요?"로 자주 이어집니다. 기본 답은 **프로세스 수 × (스레드 또는 이벤트 루프)** 구조입니다.

- **WSGI (Django, Flask):** Gunicorn 같은 서버가 워커 프로세스를 여러 개 띄우고, 각 워커가 동기 방식으로 요청을 처리합니다. CPU 코어 활용은 프로세스 수로 얻습니다.
- **ASGI (FastAPI, Starlette):** Uvicorn 같은 서버가 워커마다 이벤트 루프를 돌려 한 프로세스가 많은 I/O 요청을 겹쳐 처리합니다.

워커를 늘리면 처리량은 오르지만 프로세스마다 메모리와 DB 커넥션 풀이 따로 생기므로, 워커 수는 코어 수와 커넥션 한도를 함께 보고 정합니다.

---

## 장점과 주의점

### 장점

- **생산성:** 문법이 간결하고 프레임워크 선택지가 넓습니다.
- **생태계:** 웹, 데이터, 배치, 자동화까지 폭넓게 대응할 수 있습니다.
- **학습 비용:** 팀 합류와 온보딩이 비교적 빠른 편입니다.

### 주의점

- **성능 특성:** CPU-bound 워크로드에서는 프로세스 분리 같은 구조적 보완이 필요할 수 있습니다.
- **런타임 특성:** GIL과 이벤트 루프의 제약을 이해하지 않으면 병목 판단이 흐려질 수 있습니다.
- **유지보수:** 동적 타이핑에 기대면 큰 코드베이스에서 실수가 숨어들기 쉽습니다.

그래서 실무에서는 타입 힌트와 정적 분석(mypy 등), 테스트 자동화, CPU 집약적 워크로드 분리, 비동기 경계와 블로킹 호출 관리를 함께 챙깁니다. 장점과 함께 이 보완책까지 말해야 "Python으로 큰 서비스를 운영할 수 있나요?"라는 질문에 답이 됩니다.

---

## 코드 예시

아래 예시는 여러 외부 API 요청을 `asyncio`로 동시에 처리하는 기본 패턴입니다.

```python
import asyncio


async def fetch_profile(user_id: int) -> str:
    await asyncio.sleep(0.1)  # 외부 API 대기라고 가정
    return f"profile:{user_id}"


async def fetch_profiles(user_ids: list[int]) -> list[str]:
    tasks = [fetch_profile(user_id) for user_id in user_ids]
    return await asyncio.gather(*tasks)


def main() -> None:
    profiles = asyncio.run(fetch_profiles([1, 2, 3]))
    print(profiles)  # ['profile:1', 'profile:2', 'profile:3']


if __name__ == "__main__":
    main()
```

이 예시에서 중요한 포인트는 다음과 같습니다.

- 각 작업은 CPU 계산보다 대기 시간이 큰 I/O라고 가정합니다. 세 요청이 약 0.1초 안에 함께 끝납니다.
- `asyncio.gather()`는 기본 설정에서 하나가 실패해도 나머지 작업을 취소하지 않습니다. 하나가 실패하면 나머지를 취소해야 한다면 3.11부터 제공되는 `asyncio.TaskGroup`을 씁니다.[^python-asyncio-task]
- 이 패턴은 I/O-bound 작업에는 잘 맞지만, CPU 집약적 계산을 빠르게 만드는 도구는 아닙니다.

---

## 면접 포인트

- **Python은 간결한 문법과 풍부한 생태계 덕분에 백엔드에서 빠른 개발과 운영 자동화에 강합니다.**
- **GIL은 CPython의 실행 특성이며, 기본 빌드에서는 하나의 인터프리터 안에서 CPU-bound 스레드 확장을 막습니다.**
- **3.12의 인터프리터별 GIL, 3.14에서 공식 지원된 선택형 free-threaded 빌드까지 말하되, 기본 빌드는 여전히 GIL 빌드라는 점과 그 트레이드오프를 함께 설명합니다.**
- **I/O-bound 작업에는 스레드나 `asyncio`가 실용적이고, CPU 집약적 작업은 프로세스 분리나 다른 실행 전략을 검토합니다.**
- **웹 서버의 동시성은 워커 프로세스 수와 스레드 또는 이벤트 루프의 조합으로 설명합니다.**

---

## 참고 자료

[^python-asyncio]: [Python Documentation, "`asyncio` — Asynchronous I/O"](https://docs.python.org/3/library/asyncio.html)
[^python-asyncio-task]: [Python Documentation, "Coroutines and Tasks"](https://docs.python.org/3/library/asyncio-task.html)
[^python-threading]: [Python Documentation, "`threading` — Thread-based parallelism"](https://docs.python.org/3/library/threading.html)
[^python-free-threading]: [Python Documentation, "Python support for free threading"](https://docs.python.org/3/howto/free-threading-python.html)
[^python-314]: [Python Documentation, "What's New In Python 3.14"](https://docs.python.org/3/whatsnew/3.14.html)
[^python-gc]: [Python Documentation, "`gc` — Garbage Collector interface"](https://docs.python.org/3/library/gc.html)
[^pep684]: [PEP 684, "A Per-Interpreter GIL"](https://peps.python.org/pep-0684/)
[^pep779]: [PEP 779, "Criteria for supported status for free-threaded Python"](https://peps.python.org/pep-0779/)
