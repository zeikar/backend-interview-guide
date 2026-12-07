---
title: Go
description: Go 면접에서 자주 나오는 goroutine이 가벼운 이유, G-M-P 스케줄러, context로 취소를 전파해 goroutine 누수를 막는 방법을 예제와 함께 설명합니다.
parent: 프로그래밍
nav_order: 2
---

# Go

## 목차

- [Go란](#go란)
- [Go의 핵심 특징](#go의-핵심-특징)
- [동시성과 병렬성](#동시성과-병렬성)
- [Goroutine과 Channel](#goroutine과-channel)
- [Context와 취소 전파](#context와-취소-전파)
- [Go가 백엔드에서 많이 쓰이는 이유](#go가-백엔드에서-많이-쓰이는-이유)
- [Go 사용 시 주의할 점](#go-사용-시-주의할-점)
- [코드 예시](#코드-예시)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## Go란

**Go** 는 Google이 만든 정적 타입 컴파일 언어로, 단순한 문법과 빠른 빌드, 내장된 동시성 모델 덕분에 서버와 인프라 소프트웨어에서 널리 사용됩니다.[^go-home]

Go 면접은 보통 "왜 goroutine이 가벼운가", "요청이 취소되면 하위 작업을 어떻게 멈추나", "에러를 어떻게 다루나"로 이어집니다. 이 문서는 그 세 축을 중심으로 정리합니다.

---

## Go의 핵심 특징

- **정적 타입 언어:** 컴파일 시점에 많은 오류를 잡을 수 있습니다.
- **단순한 문법:** 문법 요소가 상대적으로 적어서 팀 단위 일관성이 좋습니다.
- **빠른 빌드와 배포:** 빌드 속도가 빠르고 의존성을 묶은 단일 바이너리로 배포하기 쉽습니다.
- **강한 표준 라이브러리:** HTTP 서버, JSON 처리, 동시성 도구 등이 기본 제공됩니다.[^go-doc]
- **암묵적 인터페이스:** 타입이 인터페이스의 메서드를 모두 가지면 `implements` 선언 없이 그 인터페이스를 만족합니다. 사용하는 쪽에서 작은 인터페이스를 정의하는 문화가 여기서 나옵니다.[^go-spec]
- **제네릭:** Go 1.18부터 타입 파라미터를 지원합니다. 그래서 "Go에는 제네릭이 없다"는 1.18 이전 기준의 설명입니다.[^go118]
- **가비지 컬렉션:** 동시 실행(concurrent) mark-sweep 방식의 GC가 메모리를 회수합니다. 지연과 메모리 사용량은 `GOGC`, `GOMEMLIMIT`로 조정합니다.[^go-gc] GC 일반론은 [메모리와 실행 모델 (Memory & Execution Model)](memory-execution-model.md)을 참고합니다.

Go는 "아주 많은 기능"보다 **제약을 두어 일관성과 생산성을 얻는 언어**라는 점이 매력입니다.

---

## 동시성과 병렬성

- **동시성(Concurrency):** 여러 작업이 겹쳐 진행되도록 구조화하는 것. 실제로 같은 순간에 실행되는지와는 무관합니다.
- **병렬성(Parallelism):** 여러 작업이 실제로 같은 순간에 여러 코어에서 실행되는 것

Go는 동시성을 언어 차원에서 다루기 쉽게 만든 것이 강점입니다. 병렬 실행은 CPU 코어와 런타임 스케줄러가 뒷받침할 때 함께 따라옵니다.

면접에서는 Go를 **goroutine과 channel로 동시성을 다루기 쉽게 만든 언어**라고 설명합니다. 개념 일반론은 [동시성 (Concurrency)](concurrency.md)에서 다룹니다.

---

## Goroutine과 Channel

### Goroutine

`go` 문은 함수를 독립적인 goroutine으로 실행합니다.[^go-spec] goroutine이 OS 스레드보다 가벼운 이유는 두 가지로 설명합니다.

- **작고 늘어나는 스택:** 새 goroutine은 몇 KB 수준의 스택으로 시작하고, 부족하면 런타임이 자동으로 늘리거나 줄입니다. 그래서 수만 개를 띄워도 메모리 부담이 작습니다.[^go-faq]
- **사용자 공간 스케줄링:** 커널이 아니라 Go 런타임이 goroutine을 OS 스레드 위에 배치하므로 전환 비용이 낮습니다.

### 스케줄러: G-M-P 모델

Go 런타임 스케줄러는 세 요소로 설명합니다.[^go-runtime-proc]

- **G (goroutine):** 실행할 작업 단위
- **M (machine):** 실제 OS 스레드
- **P (processor):** Go 코드를 실행할 권한과 로컬 실행 큐. M은 P를 잡아야 Go 코드를 실행하며, P의 개수가 `GOMAXPROCS`입니다.

동작은 다음처럼 정리합니다.

- 각 P는 자기 큐의 G를 실행하고, 큐가 비면 다른 P의 큐에서 작업을 훔쳐 옵니다(work stealing).
- G가 블로킹 시스템 콜에 들어가면 런타임이 P를 다른 M에 넘겨 나머지 goroutine이 계속 실행됩니다.[^go-faq]
- 네트워크 I/O를 기다리는 G는 런타임의 netpoller(epoll, kqueue 기반)에 등록되고 OS 스레드를 점유하지 않습니다. 그래서 코드는 블로킹처럼 쓰지만 내부는 이벤트 기반으로 동작합니다. 이벤트 루프와의 비교는 [네트워크 I/O와 이벤트 루프 (Network I/O and Event Loop)](network-io-and-event-loop.md)를 참고합니다.

컨테이너 환경의 꼬리질문도 자주 나옵니다. Go 1.25부터 Linux에서는 cgroup CPU 한도(Kubernetes의 CPU limit)가 논리 CPU 수보다 작으면 `GOMAXPROCS` 기본값을 그 한도로 맞춥니다. 이전 버전에서는 노드 전체 코어 수로 잡혀 CPU 스로틀링이 생길 수 있어 직접 설정하는 경우가 많았습니다.[^go125]

### Channel

channel은 goroutine 사이에서 값을 주고받는 통신 수단입니다. Go 스펙은 `select`와 channel 송수신 규칙을 언어 수준으로 정의합니다.[^go-spec]

- **장점:** 공유 메모리 대신 메시지 전달 모델을 만들기 쉽고, 파이프라인과 fan-out/fan-in 패턴을 표현하기 좋습니다.
- **장점:** `select`로 여러 channel 이벤트와 취소 신호를 함께 기다릴 수 있습니다.
- **한계:** 모든 동시성 문제를 channel로 풀면 오히려 복잡해집니다. 단순한 공유 카운터나 맵 보호는 `sync.Mutex`가 더 읽기 쉽습니다.

mutex와 channel은 문제 유형에 따라 골라 쓰는 도구입니다.

---

## Context와 취소 전파

goroutine은 스스로 멈추지 않습니다. 클라이언트가 연결을 끊었거나 타임아웃이 지났는데도 하위 goroutine이 계속 DB나 외부 API를 기다리면 **goroutine 누수**가 생깁니다. Go는 이 문제를 `context.Context`로 풉니다.[^go-context]

- **취소 전파:** `context.WithCancel`, `WithTimeout`, `WithDeadline`으로 만든 하위 context는 부모가 취소되면 함께 취소됩니다.
- **요청 범위 전달:** HTTP 핸들러는 `r.Context()`를 받아 DB 호출, 외부 HTTP 호출까지 첫 번째 인자로 넘깁니다.
- **종료 감지:** 오래 도는 goroutine은 `select`로 `ctx.Done()`을 함께 기다리다가 신호가 오면 정리하고 빠져나옵니다.

면접에서는 "타임아웃을 어디서 정하고, 그 신호가 어떻게 하위 호출까지 전달되는가"를 설명하면 됩니다. 또한 context에 요청 범위가 아닌 일반 설정값까지 담으면 의존성이 드러나지 않으므로 피합니다.

---

## Go가 백엔드에서 많이 쓰이는 이유

- **네트워크 서버 작성이 편하다:** 표준 `net/http`만으로 운영 가능한 서버를 만들 수 있습니다.
- **동시 요청 처리 모델이 자연스럽다:** 요청마다 goroutine을 쓰는 단순한 코드가 netpoller 덕분에 많은 연결로 확장됩니다.
- **컴파일과 배포가 빠르다:** 단일 바이너리라 컨테이너 이미지가 작고 단순합니다.
- **클라우드/인프라 생태계와 궁합이 좋다:** Docker, Kubernetes 같은 도구가 Go로 작성되었습니다.

---

## Go 사용 시 주의할 점

- **에러 처리가 장황해질 수 있음:** 예외 대신 에러 값을 반환하므로 `if err != nil`이 반복됩니다. 대신 흐름이 명시적입니다. 원인을 보존하려면 `fmt.Errorf("load user: %w", err)`로 감싸고, 상위에서 `errors.Is`/`errors.As`로 판별합니다.[^go-errors] 언어별 비교는 [에러 처리와 디버깅 (Error Handling and Debugging)](error-handling-and-debugging.md)을 참고합니다.
- **goroutine 누수:** 종료 조건이 없거나 받는 쪽이 사라진 channel에 보내면 goroutine이 영원히 남습니다. context 취소와 버퍼 크기를 함께 설계합니다.
- **deadlock 가능성:** channel 송수신 짝이 맞지 않으면 쉽게 막힙니다.
- **race condition:** 공유 데이터 접근은 `sync.Mutex`나 `sync/atomic`으로 보호하고, `go test -race`로 검출합니다.
- **루프 변수 캡처:** Go 1.22부터 `for` 루프 변수가 반복마다 새로 만들어져 클로저 캡처 버그가 사라졌습니다. 단, `go.mod`의 `go` 버전이 1.22 이상인 모듈에만 적용됩니다.[^go-loopvar]
- **추상화 수준:** 인터페이스와 제네릭을 쓸 수 있지만, Go 문화는 필요한 만큼만 작은 인터페이스로 추상화하는 쪽을 선호합니다.

---

## 코드 예시

아래 예시는 느린 작업을 goroutine으로 실행하되, context 타임아웃으로 기다림의 상한을 두는 패턴입니다.

```go
package main

import (
	"context"
	"fmt"
	"time"
)

func slowQuery(ctx context.Context, result chan<- string) {
	select {
	case <-time.After(200 * time.Millisecond): // 느린 DB 호출이라고 가정
		result <- "rows"
	case <-ctx.Done(): // 호출자가 포기하면 즉시 종료
		return
	}
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	result := make(chan string, 1) // 버퍼 1: 받는 쪽이 떠나도 송신이 막히지 않음
	go slowQuery(ctx, result)

	select {
	case r := <-result:
		fmt.Println("result:", r)
	case <-ctx.Done():
		fmt.Println("timeout:", ctx.Err()) // timeout: context deadline exceeded
	}
}
```

이 예시에서 중요한 포인트는 다음입니다.

- `chan<- string`은 송신 전용 channel 타입이고, `<-result`는 값을 받을 때까지 대기합니다.
- 버퍼 없는 channel이었다면 타임아웃 뒤 받는 쪽이 사라져 `result <- "rows"`가 영원히 막히는 누수가 생길 수 있습니다.
- `defer cancel()`은 context 자원을 해제하고, 하위 goroutine에 종료 신호를 보냅니다.

---

## 면접 포인트

- **Go의 핵심은 단순한 문법, 빠른 빌드, 동시성 친화적인 모델이며, 인터페이스는 암묵적으로 만족되고 제네릭은 1.18부터 지원됩니다.**
- **goroutine은 작은 가변 스택과 G-M-P 스케줄러 덕분에 가볍고, 네트워크 대기 중에는 netpoller에 맡겨져 OS 스레드를 점유하지 않습니다.**
- **컨테이너에서는 `GOMAXPROCS`가 CPU limit과 맞는지 확인하며, Go 1.25부터는 Linux cgroup 한도를 기본으로 반영합니다.**
- **취소와 타임아웃은 `context.Context`로 하위 호출까지 전파하고, 이것이 goroutine 누수를 막는 기본 수단입니다.**
- **channel은 통신 도구이지 만능 해법이 아니며, deadlock, race condition, goroutine 누수 같은 실무 리스크와 `-race` 검출까지 함께 설명합니다.**

---

## 참고 자료

[^go-home]: [Go, "The Go Programming Language"](https://go.dev/)
[^go-doc]: [Go, "Documentation"](https://go.dev/doc)
[^go-spec]: [Go, "The Go Programming Language Specification"](https://go.dev/ref/spec)
[^go-faq]: [Go, "Frequently Asked Questions: Why goroutines instead of threads?"](https://go.dev/doc/faq#goroutines)
[^go-runtime-proc]: [Go source, "runtime/proc.go: Goroutine scheduler"](https://go.dev/src/runtime/proc.go)
[^go125]: [Go, "Go 1.25 Release Notes: Container-aware GOMAXPROCS"](https://go.dev/doc/go1.25)
[^go118]: [Go, "Go 1.18 Release Notes: Generics"](https://go.dev/doc/go1.18)
[^go-gc]: [Go, "A Guide to the Go Garbage Collector"](https://go.dev/doc/gc-guide)
[^go-context]: [Go, "Package context"](https://pkg.go.dev/context)
[^go-errors]: [Go Blog, "Working with Errors in Go 1.13"](https://go.dev/blog/go1.13-errors)
[^go-loopvar]: [Go Blog, "Fixing For Loops in Go 1.22"](https://go.dev/blog/loopvar-preview)
