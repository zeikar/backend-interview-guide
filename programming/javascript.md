---
title: JavaScript
description: JavaScript 면접의 싱글 스레드 비동기 처리, Node.js 이벤트 루프 단계와 nextTick, Promise 실행 순서, libuv 스레드 풀이 파일 I/O를 맡는 이유를 다룹니다.
parent: 프로그래밍
nav_order: 1
---

# JavaScript

## 목차

- [JavaScript란](#javascript란)
- [JavaScript의 핵심 특징](#javascript의-핵심-특징)
- [스코프와 클로저](#스코프와-클로저)
- [비동기 모델과 이벤트 루프](#비동기-모델과-이벤트-루프)
- [Promise와 async/await](#promise와-asyncawait)
- [백엔드 개발 관점에서 중요한 포인트](#백엔드-개발-관점에서-중요한-포인트)
- [코드 예시](#코드-예시)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## JavaScript란

**JavaScript** 는 웹 브라우저와 서버 환경(Node.js)에서 널리 사용되는 범용 프로그래밍 언어입니다. 문법은 비교적 가볍지만, 프로토타입 기반 객체 모델, 클로저, 이벤트 루프, 비동기 프로그래밍 모델까지 함께 이해해야 실제로 제대로 다룰 수 있습니다.[^mdn-guide][^ecma262]

백엔드 면접에서는 "프론트엔드 언어"라고만 설명하기보다, **이벤트 루프 기반의 비동기 처리 모델을 가진 언어**로 설명합니다. 이때 언어 명세(ECMAScript)와 런타임을 구분하면 답이 선명해집니다. 명세는 언어 문법과 Promise 같은 동작을 정의하고, Node.js 같은 런타임은 V8 엔진 위에 이벤트 루프, 파일/네트워크 I/O, 타이머를 붙여 제공합니다. "JavaScript는 싱글 스레드"라는 말은 **JS 코드를 실행하는 메인 스레드가 하나**라는 뜻이지, 런타임 전체가 스레드 하나로 동작한다는 뜻이 아닙니다.

이 문서는 **클로저, 그리고 이벤트 루프와 Promise를 중심으로 한 비동기 실행 순서**를 다룹니다. 서버 실행 모델 비교는 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md) 문서에서 다룹니다.

---

## JavaScript의 핵심 특징

- **동적 타입:** 변수 선언 시 타입을 고정하지 않으며, 런타임에 값의 형태가 결정됩니다.
- **함수 일급 객체:** 함수를 값처럼 전달하고 반환할 수 있습니다.
- **프로토타입 기반 객체 모델:** 클래스 문법이 있어도 내부적으로는 프로토타입 체계를 사용합니다.[^ecma262]
- **단일 스레드 실행 모델:** 하나의 실행 흐름 위에서 이벤트 루프와 비동기 API를 조합해 동시성을 다룹니다.[^mdn-event-loop]
- **광범위한 실행 환경:** 브라우저, Node.js, 서버리스 런타임 등 다양한 환경에서 사용됩니다.

JavaScript의 장점은 생산성과 생태계이지만, 그만큼 **암묵적 형변환, 실행 순서, 비동기 흐름**을 정확히 이해하는 것이 중요합니다.

---

## 스코프와 클로저

JavaScript는 **렉시컬 스코프(Lexical Scope)** 를 사용합니다. 즉, 함수가 어디서 호출되었는지가 아니라 **어디서 선언되었는지**에 따라 접근 가능한 변수가 결정됩니다.

- **`var`:** 함수 스코프
- **`let`, `const`:** 블록 스코프
- **클로저:** 함수가 선언될 당시의 렉시컬 환경을 함께 유지하는 특성[^mdn-closures]

`let`, `const`도 호이스팅은 되지만, 선언문에 도달하기 전까지는 **TDZ(Temporal Dead Zone)** 에 있어 접근하면 `ReferenceError`가 납니다. `var`는 `undefined`로 초기화되어 에러 없이 읽히기 때문에 버그가 숨기 쉽습니다.[^mdn-let]

클로저는 "상태를 캡슐화하는 데 쓰이는 함수"로 연결해서 설명합니다.

```javascript
function createCounter() {
  let count = 0;

  return function () {
    count += 1;
    return count;
  };
}

const next = createCounter();
console.log(next()); // 1
console.log(next()); // 2
```

위 예시에서 내부 함수는 외부 함수의 `count`를 계속 참조합니다. 이것이 클로저의 대표 예시입니다.

---

## 비동기 모델과 이벤트 루프

JavaScript는 보통 단일 스레드로 코드를 실행하지만, I/O나 타이머 같은 비동기 작업은 런타임이 처리한 뒤 콜백이나 태스크를 다시 실행 큐로 넘깁니다.[^mdn-event-loop]

이때 중요한 개념은 다음과 같습니다.

- **Call Stack:** 현재 실행 중인 함수 스택
- **Task Queue / Callback Queue:** 타이머, I/O 완료 후 실행될 작업 대기열
- **Microtask Queue:** Promise 후속 처리처럼 더 우선순위가 높은 작업 대기열
- **Event Loop:** 스택이 비면 큐의 작업을 실행 흐름으로 넣는 메커니즘

Task와 Microtask 구분은 HTML 명세의 이벤트 루프 용어입니다.[^mdn-event-loop] 핵심 규칙은 "현재 작업이 끝나면 Microtask를 모두 비운 뒤 다음 Task로 넘어간다"입니다.

**"JavaScript는 싱글 스레드인데 어떻게 비동기를 처리하나요?"** JavaScript 코드는 한 스레드에서 실행되고, I/O와 타이머는 런타임이 맡습니다. 작업이 끝나면 콜백이 큐에 들어가고, 스택이 비면 이벤트 루프가 꺼내 실행합니다. 백엔드 면접이라면 아래 Node.js 동작까지 이어서 설명합니다. 운영체제 수준의 I/O 멀티플렉싱(epoll, kqueue)은 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md)에서 다룹니다.

### Node.js 이벤트 루프 단계

Node.js의 이벤트 루프(libuv)는 한 바퀴를 여러 단계(phase)로 나눠 돕니다.[^node-event-loop]

| **단계** | **실행되는 콜백** |
| --- | --- |
| timers | 만료된 `setTimeout`, `setInterval` 콜백 |
| pending callbacks | 이전 바퀴에서 미뤄진 일부 시스템 I/O 콜백 |
| poll | 새 I/O 이벤트를 가져와 대부분의 I/O 콜백 실행. 할 일이 없으면 여기서 대기 |
| check | `setImmediate` 콜백 |
| close callbacks | `socket.on('close')` 같은 종료 콜백 |

단계 사이사이와 각 콜백이 끝날 때마다 Node.js는 두 큐를 먼저 비웁니다.

- **`process.nextTick` 큐:** 이벤트 루프 단계와 무관하게 현재 작업이 끝나자마자 처리됩니다.[^node-event-loop]
- **Promise Microtask 큐:** nextTick 큐를 비운 직후 이어서 비웁니다.[^node-process]

```javascript
setTimeout(() => console.log("timeout"), 0);
setImmediate(() => console.log("immediate"));
Promise.resolve().then(() => console.log("promise"));
process.nextTick(() => console.log("nextTick"));
console.log("sync");

// CommonJS 파일로 실행한 결과
// sync → nextTick → promise → timeout → immediate
```

이 순서에는 꼬리질문으로 이어지는 예외가 두 가지 있습니다.

- **`setTimeout(0)`과 `setImmediate`:** 메인 모듈에서 호출하면 둘의 순서는 프로세스 성능에 따라 달라질 수 있습니다. I/O 콜백 안에서 호출하면 poll 다음이 check 단계이므로 `setImmediate`가 항상 먼저입니다.[^node-event-loop]
- **ES 모듈(`.mjs` 또는 `"type": "module"`)의 최상위 코드:** 모듈 평가 자체가 Microtask 처리 중에 일어나므로, 최상위에서 예약한 Promise 콜백이 nextTick보다 먼저 실행됩니다. 타이머나 I/O 콜백 안에서는 CommonJS와 같은 순서입니다.[^node-process]

또 재귀적으로 `process.nextTick`을 걸면 이벤트 루프가 다음 단계로 넘어가지 못해 I/O 처리가 계속 밀릴 수 있습니다. Node.js 공식 문서도 다음 바퀴로 미루는 용도에는 `setImmediate`를 권장합니다.[^node-event-loop]

### "싱글 스레드인데 파일 I/O는 누가 하나요?"

Node.js는 I/O 종류에 따라 처리 경로가 다릅니다.[^node-dont-block]

- **네트워크 I/O:** OS의 논블로킹 알림(Linux epoll, macOS kqueue, Windows IOCP)으로 이벤트 루프가 직접 다룹니다.
- **Worker Pool (libuv 스레드 풀):** OS가 논블로킹 버전을 제공하지 않거나 CPU를 많이 쓰는 작업을 맡습니다. 파일 시스템 API 대부분, `dns.lookup()`, `crypto.pbkdf2()` 같은 일부 crypto, zlib 압축이 여기서 실행됩니다. 기본 크기는 4이고 `UV_THREADPOOL_SIZE`로 조정합니다.[^libuv-threadpool]
- **사용자 CPU 작업:** JS 코드 자체는 메인 스레드에서 돌기 때문에, 무거운 계산은 `worker_threads`나 별도 프로세스로 분리합니다.

스레드 풀이 작으면 파일 읽기와 `dns.lookup()`이 서로를 기다리는 병목이 생길 수 있다는 점까지 말하면 운영 경험이 드러납니다.

---

## Promise와 async/await

콜백만으로 비동기 흐름을 관리하면 중첩이 깊어지고 에러 처리도 불편해지기 쉽습니다. Promise는 비동기 작업의 완료 상태를 표현하고, `async/await`는 이를 동기 코드처럼 읽기 쉽게 만들어 줍니다.[^mdn-promise][^mdn-async]

- **Promise:** 성공(`fulfilled`), 실패(`rejected`), 대기(`pending`) 상태를 가집니다.
- **`then` / `catch`:** 후속 처리와 에러 처리를 연결합니다.
- **`async/await`:** Promise 기반 비동기 코드를 더 읽기 쉽게 표현합니다.

중요한 점은 `await`가 "블로킹"이 아니라, **현재 async 함수의 실행을 일시 중단하고 Promise가 끝난 뒤 이어서 실행하는 문법**이라는 것입니다.

여러 Promise를 함께 기다릴 때는 실패 처리 방식에 따라 고릅니다.

- **`Promise.all`:** 하나라도 reject되면 즉시 reject됩니다. 다만 나머지 작업이 취소되지는 않고 계속 실행됩니다.
- **`Promise.allSettled`:** 성공과 실패를 모두 모아 결과를 받습니다.
- **취소가 필요할 때:** `AbortController`의 `signal`을 `fetch` 같은 API에 넘겨 실제로 작업을 중단합니다.

---

## 백엔드 개발 관점에서 중요한 포인트

- **I/O 중심 작업에 유리:** 파일, 네트워크, API 호출처럼 I/O 비중이 큰 서버 작업에 잘 맞습니다.
- **CPU 바운드 작업은 주의:** 무거운 계산은 이벤트 루프를 오래 점유해 전체 응답성을 떨어뜨릴 수 있습니다.
- **에러 흐름 관리:** 처리되지 않은 Promise rejection이 생기면 Node.js 15부터는 기본적으로 예외로 승격되어 프로세스가 종료됩니다.[^node-cli] 그래서 모든 Promise 체인 끝에 `catch`나 `try/await`를 두고, 전역 핸들러는 로그를 남기고 재시작하는 마지막 안전망으로만 씁니다. 에러 분류와 전파 원칙은 [에러 처리와 디버깅 (Error Handling and Debugging)](error-handling-and-debugging.md)을 참고합니다.
- **타입 안정성 보완:** 규모가 커질수록 TypeScript 같은 보완 수단을 함께 쓰는 경우가 많습니다.
- **실행 순서 이해:** Promise, `setTimeout`, `process.nextTick` 같은 동작 차이를 이해해야 운영 중 디버깅이 수월합니다.

백엔드에서 JavaScript를 설명할 때는 문법보다 **이벤트 루프, 비동기 I/O, CPU 작업 한계**를 같이 묶어 말합니다. 동시성 일반론은 [동시성 (Concurrency)](concurrency.md)에서 다룹니다.

---

## 코드 예시

```javascript
function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function processJob(name) {
  console.log(`start: ${name}`);
  await delay(100);
  console.log(`done: ${name}`);
}

async function main() {
  await Promise.all([processJob("email"), processJob("billing")]);
  console.log("all jobs completed");
}

main().catch((error) => {
  console.error("job failed", error);
});
```

이 코드는 두 작업의 대기 시간을 겹쳐 **동시에(concurrently)** 진행하는 예시입니다. 출력은 `start: email`, `start: billing`, `done: email`, `done: billing`, `all jobs completed` 순서이고 전체 시간은 약 100ms입니다. JS 코드는 하나의 스레드에서 실행되므로 CPU 병렬 실행은 아니며, 기다리는 시간만 겹친 것입니다.

---

## 면접 포인트

- **JavaScript는 동적 타입, 함수 일급 객체, 프로토타입 기반 객체 모델을 가진 언어입니다.**
- **백엔드 관점에서는 이벤트 루프와 비동기 I/O 모델을 이해하고 설명하는 것이 중요합니다.**
- **클로저는 함수가 선언될 당시의 렉시컬 환경을 유지하는 특성으로 설명하면 됩니다.**
- **Promise와 `async/await`는 비동기 흐름을 구조화하는 도구이며, CPU 작업을 빠르게 만들어 주는 기능은 아닙니다.**
- **Node.js 이벤트 루프는 timers → poll → check 단계로 돌고, 각 콜백 뒤에 nextTick 큐와 Promise Microtask 큐를 먼저 비웁니다.**
- **네트워크 I/O는 OS 알림으로, 파일 I/O와 일부 crypto·zlib는 libuv Worker Pool에서 처리하며, 긴 CPU 작업은 이벤트 루프를 막으므로 `worker_threads`나 별도 프로세스로 분리합니다.**

---

## 참고 자료

[^mdn-guide]: [MDN Web Docs, "JavaScript Guide"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide)
[^mdn-closures]: [MDN Web Docs, "Closures"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures)
[^mdn-event-loop]: [MDN Web Docs, "JavaScript execution model"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Execution_model)
[^mdn-let]: [MDN Web Docs, "let"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/let)
[^node-event-loop]: [Node.js, "The Node.js Event Loop"](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick)
[^node-process]: [Node.js Documentation, "process.nextTick()"](https://nodejs.org/api/process.html#processnexttickcallback-args)
[^node-dont-block]: [Node.js, "Don't Block the Event Loop (or the Worker Pool)"](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop)
[^node-cli]: [Node.js Documentation, "Command-line API: --unhandled-rejections"](https://nodejs.org/api/cli.html#--unhandled-rejectionsmode)
[^libuv-threadpool]: [libuv Documentation, "Thread pool work scheduling"](https://docs.libuv.org/en/v1.x/threadpool.html)
[^mdn-promise]: [MDN Web Docs, "Promise"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise)
[^mdn-async]: [MDN Web Docs, "async function"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/async_function)
[^ecma262]: [TC39, "ECMAScript Language Specification"](https://tc39.es/ecma262/)
