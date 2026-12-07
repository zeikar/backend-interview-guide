---
title: 로깅 및 모니터링 (Logging & Monitoring)
description: Prometheus pull 모델과 메트릭 타입, histogram 기반 p99, Alertmanager, 로그 파이프라인, 트레이스 샘플링처럼 관측성 파이프라인을 구현하고 운영하는 방법을 다룹니다.
parent: 클라우드와 인프라
nav_order: 11
---

# 로깅 및 모니터링 (Logging & Monitoring)

## 목차

- [로깅과 모니터링을 왜 묻는가](#로깅과-모니터링을-왜-묻는가)
- [수집 파이프라인 구조](#수집-파이프라인-구조)
- [메트릭: Prometheus pull 모델](#메트릭-prometheus-pull-모델)
- [메트릭 타입과 p99 계산](#메트릭-타입과-p99-계산)
- [무엇을 측정할까: RED, USE, Golden Signals](#무엇을-측정할까-red-use-golden-signals)
- [알림: Alertmanager](#알림-alertmanager)
- [로그 파이프라인](#로그-파이프라인)
- [트레이스 컨텍스트와 샘플링](#트레이스-컨텍스트와-샘플링)
- [운영 시 주의점](#운영-시-주의점)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 로깅과 모니터링을 왜 묻는가

로그, 메트릭, 트레이스는 서로 보완하는 세 신호입니다. 메트릭이 이상을 감지하고, 트레이스가 범위를 좁히고, 로그가 원인을 설명합니다.[^otel-what] 세 신호의 역할 구분, SLI/SLO 기반 알림 원칙, 런북 같은 설계 판단은 [모니터링 및 로깅 (Monitoring & Logging)](../system-design/monitoring-and-logging.md) 문서가 기준입니다.

이 문서는 **그 신호를 어떻게 수집·저장·쿼리하고 알림으로 연결하는지**라는 구현·운영 관점에 집중합니다. 면접에서는 보통 다음 꼬리질문이 나옵니다.

- Prometheus는 데이터를 어떻게 가져가나요?
- p99 지연은 어떻게 계산하나요? 평균이면 안 되나요?
- 알림이 한꺼번에 수백 개 오면 어떻게 하나요?
- 트레이스를 전부 저장하나요? 샘플링 비율은 어떻게 정하나요?

---

## 수집 파이프라인 구조

일반적인 구조는 다음과 같습니다.

```text
애플리케이션 (OTel SDK, /metrics 엔드포인트, stdout 로그)
  → 노드/Pod 단위 수집기 (OTel Collector agent, Fluent Bit)
  → 중앙 수집기 (OTel Collector gateway)
  → 저장소 (Prometheus/Mimir, Loki/Elasticsearch, Tempo/Jaeger)
  → 조회와 알림 (Grafana, Alertmanager)
```

OpenTelemetry Collector는 두 형태로 배포합니다.[^otel-agent][^otel-gateway]

| **배포 형태** | **위치** | **장점** | **주의점** |
| --- | --- | --- | --- |
| Agent | 애플리케이션 옆(사이드카)이나 노드마다(DaemonSet) | 가까운 곳에서 빠르게 받고 호스트 메타데이터를 붙이기 쉬움 | 설정이 노드마다 퍼져 있어 정책 변경이 번거로움 |
| Gateway | 클러스터·리전 단위의 독립 서비스 | 인증 정보, 필터링, 샘플링 정책을 한곳에서 관리 | 별도로 확장·이중화해야 하는 운영 대상 |

실무에서는 agent가 받아 gateway로 넘기는 2단 구성이 흔합니다. 애플리케이션이 벤더 백엔드를 직접 알지 않게 해서, 저장소를 바꿔도 애플리케이션 코드를 고치지 않는다는 점이 핵심 장점입니다.

---

## 메트릭: Prometheus pull 모델

Prometheus는 **pull 모델**입니다. 각 대상이 `/metrics` HTTP 엔드포인트로 현재 값을 노출하고, Prometheus가 주기적으로 긁어 갑니다(scrape). 대상 목록은 Kubernetes API 같은 서비스 디스커버리로 자동 갱신합니다.[^prom-overview]

| **방식** | **장점** | **주의점** |
| --- | --- | --- |
| Pull (scrape) | 대상이 살아 있는지 scrape 실패로 바로 알 수 있음, 수집 주기를 서버가 통제 | 수집 서버가 대상에 네트워크로 닿아야 함 |
| Push (Pushgateway, OTLP) | 방화벽 뒤나 짧게 끝나는 작업도 보낼 수 있음 | 대상이 죽었는지 구분하기 어렵고, 수신 측이 폭주를 받아낼 수 있어야 함 |

Pushgateway는 scrape 전에 끝나 버리는 배치 작업용으로 쓰는 보조 수단이고, 일반 서비스 메트릭을 모두 push로 보내는 용도는 아닙니다.[^prom-overview] OpenTelemetry SDK로 계측하면 OTLP로 push한 뒤 Collector가 Prometheus 형식으로 내보내거나 Prometheus 호환 저장소에 쓰는 구성도 많습니다.

---

## 메트릭 타입과 p99 계산

Prometheus의 메트릭 타입은 네 가지입니다.[^prom-types]

| **타입** | **의미** | **예시** | **주의점** |
| --- | --- | --- | --- |
| Counter | 증가만 하는 누적값, 재시작 시 0으로 리셋 | 요청 수, 에러 수 | 값 자체보다 `rate()`로 증가율을 봄, 줄어드는 값에 쓰면 안 됨 |
| Gauge | 오르내리는 현재값 | 메모리 사용량, 동시 접속 수, 큐 길이 | 순간값이라 scrape 사이의 변화는 놓칠 수 있음 |
| Histogram | 관측값을 미리 정한 구간(bucket)별로 카운트 | 요청 지연, 응답 크기 | bucket 경계를 잘못 잡으면 분위수 오차가 커짐 |
| Summary | 애플리케이션 안에서 분위수를 직접 계산 | 단일 인스턴스 지연 분위수 | 여러 인스턴스의 분위수를 합칠 수 없음 |

### 왜 평균 대신 p99이고, 왜 histogram인가

평균 지연은 소수의 느린 요청을 가립니다. 99%가 50ms이고 1%가 3초여도 평균은 80ms 정도로 보이지만, 그 1%는 실제 사용자에게는 장애입니다. 그래서 지연은 p95, p99 같은 분위수로 봅니다.

분위수를 계산하는 방법이 두 가지인데, 서비스가 여러 인스턴스로 떠 있으면 **histogram을 써야 합니다.** Summary는 인스턴스마다 분위수를 계산해 내보내므로 "인스턴스 A의 p99와 B의 p99의 평균"은 전체의 p99가 아닙니다. Histogram은 bucket 카운트를 내보내므로 서버에서 모든 인스턴스의 bucket을 더한 뒤 분위수를 추정할 수 있습니다.[^prom-histograms]

```promql
# 서비스 전체의 최근 5분 p99 지연
histogram_quantile(
  0.99,
  sum by (le) (rate(http_request_duration_seconds_bucket[5m]))
)
```

트레이드오프는 정확도입니다. 결과는 bucket 경계 사이를 보간한 추정치라서, 오차는 해당 분위수가 들어간 bucket의 폭만큼 생깁니다.[^prom-histograms] SLO 기준값(예: 300ms) 근처에 bucket 경계를 촘촘히 두는 것이 실무 요령입니다.

### 카디널리티

메트릭 이름과 라벨 값의 조합 하나하나가 별도 시계열입니다. `user_id`, `order_id`, 전체 URL 경로처럼 값이 무한히 늘어나는 라벨을 붙이면 시계열 수가 폭증해 메모리와 쿼리 성능이 무너집니다. 라벨은 `method`, `status`, 정규화한 `route`처럼 값의 종류가 유한한 것만 쓰고, 개별 요청 추적은 트레이스와 로그에 맡깁니다.[^prom-instrumentation]

---

## 무엇을 측정할까: RED, USE, Golden Signals

메트릭을 무엇부터 만들지 정할 때 쓰는 체크리스트입니다.

- **RED (요청 중심 서비스):** Rate(요청 수), Errors(에러율), Duration(지연 분포)
- **USE (자원 중심 인프라):** Utilization(사용률), Saturation(포화도, 대기열), Errors
- **Golden Signals (Google SRE):** Latency, Traffic, Errors, Saturation[^sre-monitoring]

API 서버는 RED로, DB·디스크·노드는 USE로 대시보드를 구성하면 "서비스가 느린데 원인이 자원 포화인지"를 두 화면으로 나눠 볼 수 있습니다.

---

## 알림: Alertmanager

Prometheus는 알림 규칙을 평가해 알림을 만들고, 실제 전달은 Alertmanager가 맡습니다.[^prom-overview] Alertmanager의 핵심 기능은 다음과 같습니다.[^alertmanager]

- **중복 제거와 그룹핑:** 같은 원인으로 발생한 알림을 하나의 알림으로 묶습니다. 노드 하나가 죽어 Pod 50개가 동시에 실패해도, 같은 그룹 라벨(`group_by`)로 묶어 두면 하나의 알림으로 받을 수 있습니다.
- **억제 (Inhibition):** 상위 알림이 이미 떠 있으면 하위 알림을 보내지 않습니다. "클러스터 전체 네트워크 장애"가 떠 있으면 개별 서비스 타임아웃 알림은 숨깁니다.
- **사일런스 (Silence):** 계획된 점검 중에는 특정 알림을 일정 시간 끕니다.
- **라우팅:** 라벨에 따라 팀별 채널이나 온콜 호출 도구로 보냅니다.

알림 규칙은 원인(CPU 80%)보다 **사용자 증상(에러율, 지연 SLO 위반)** 에 거는 편이 알림 피로를 줄입니다. 규칙의 `for` 기간으로 일시적 스파이크를 걸러 내고, 즉시 대응이 필요한 것만 호출(paging)로 보냅니다.

---

## 로그 파이프라인

- **구조화 로그:** JSON처럼 필드가 있는 형식으로 남기고 `trace_id`, `service`, `version`을 공통 필드로 넣습니다.
- **수집:** 컨테이너 환경에서는 애플리케이션이 stdout으로 쓰고, 노드마다 뜬 수집기(Fluent Bit, OTel Collector)가 읽어 Kubernetes 메타데이터를 붙여 보냅니다. 애플리케이션이 로그 저장소에 직접 쓰지 않게 해서 저장소 장애가 서비스로 번지지 않게 합니다.
- **민감정보 마스킹:** 토큰, 비밀번호, 개인정보는 애플리케이션에서 먼저 걸러내고, 수집기에서 한 번 더 필터링합니다.

저장소 선택은 인덱싱 방식의 트레이드오프입니다.

| **저장소** | **인덱싱** | **장점** | **주의점** |
| --- | --- | --- | --- |
| Elasticsearch (ELK) | 로그 본문 전체 인덱싱 | 임의 키워드 검색이 빠름 | 인덱스 저장·운영 비용이 큼 |
| Loki | 라벨(메타데이터)만 인덱싱, 본문은 압축 저장 | 저장 비용이 낮고 object storage 활용 | 라벨로 범위를 좁힌 뒤 본문을 훑으므로 라벨 설계가 성능을 좌우 |

Loki도 Prometheus처럼 라벨 조합마다 스트림이 생기므로, 라벨은 적고 값의 종류가 유한한 것으로 고릅니다.[^loki-overview]

---

## 트레이스 컨텍스트와 샘플링

분산 트레이싱은 요청마다 trace ID를 만들고, 서비스 호출과 메시지 헤더로 전파해 구간(span)을 이어 붙입니다. HTTP에서는 W3C Trace Context의 `traceparent` 헤더가 표준이고, 메시지 큐를 거치면 producer와 consumer 양쪽에서 전파를 이어 줘야 트레이스가 끊기지 않습니다.[^otel-context]

모든 트레이스를 저장하면 비용이 크기 때문에 샘플링을 합니다.[^otel-sampling]

| **방식** | **결정 시점** | **장점** | **주의점** |
| --- | --- | --- | --- |
| Head sampling | 요청 시작 시 (예: 10% 확률) | 단순하고 비용이 예측 가능, 버릴 데이터를 아예 만들지 않음 | 에러나 느린 요청을 골라 남길 수 없음 |
| Tail sampling | 트레이스가 끝난 뒤 전체 span을 보고 | 에러·고지연 트레이스를 우선 보존 | 트레이스 전체를 메모리에 모아야 하므로 상태를 가진 수집기가 필요 |

Tail sampling은 보통 Collector gateway에서 합니다. 한 트레이스의 span이 모두 같은 Collector 인스턴스에 모여야 판단할 수 있으므로, 앞단에서 trace ID 기준으로 라우팅하는 2단 구성을 씁니다.[^otel-gateway]

두 방식을 같은 트레이스에 겹쳐 쓸 때는 주의합니다. head sampling에서 버린 트레이스는 Collector까지 오지 않으므로, head에서 10%만 남기면 tail 정책이 볼 수 있는 에러 트레이스도 그 10%뿐입니다.[^otel-sampling]

면접에서 "샘플링 비율을 어떻게 정하나요?"라고 물으면 이렇게 답합니다. 에러와 느린 요청을 반드시 남겨야 한다면 애플리케이션은 span을 모두 Collector로 보내고, tail sampling 정책에서 에러와 SLO를 넘긴 요청은 전부, 정상 요청은 일부(예: 1~10%)만 저장합니다. 대신 Collector가 트레이스가 끝날 때까지 span을 버퍼링해야 하므로 메모리와 인스턴스 비용이 듭니다. 그 비용이 부담되면 head sampling만 쓰고 에러 분석은 로그와 메트릭으로 보완합니다. 비율은 저장 비용과 "장애 시 볼 트레이스가 충분한가"를 함께 보고 조정합니다.

---

## 운영 시 주의점

- **관측성 비용:** 로그 양과 메트릭 카디널리티가 저장 비용을 좌우합니다. 디버그 로그는 기본 비활성화하고 보존 기간을 신호별로 다르게 둡니다.
- **수집 경로 장애:** 수집기가 밀리면 버퍼가 차서 데이터가 유실되거나 애플리케이션이 느려질 수 있습니다. 수집기 자체의 큐 길이와 드롭 수도 모니터링합니다.
- **신호 간 연결:** 메트릭 그래프에서 해당 시점의 트레이스로, 트레이스에서 해당 로그로 넘어갈 수 있도록 trace ID와 exemplar를 연결합니다.
- **배포 표시:** 대시보드에 배포 시점을 표시하면 "최근 배포 때문인가"를 바로 판단할 수 있습니다.

---

## 면접 포인트

- **Prometheus는 대상의 `/metrics`를 주기적으로 긁어 가는 pull 모델이고, 짧은 배치 작업은 Pushgateway로 보완합니다.**
- **Counter는 `rate()`로, Gauge는 현재값으로, 지연은 histogram으로 봅니다.**
- **p99는 평균이 가리는 꼬리 지연을 보기 위해 쓰고, 여러 인스턴스를 합쳐야 하므로 summary가 아니라 histogram과 `histogram_quantile`로 계산합니다.**
- **`user_id` 같은 고카디널리티 라벨은 메트릭과 Loki 라벨에서 빼고 트레이스·로그로 보냅니다.**
- **Alertmanager의 그룹핑과 억제로 알림 폭주를 줄이고, 알림은 사용자 증상과 SLO 위반에 겁니다.**
- **head sampling은 단순하지만 에러를 골라 남길 수 없고, 에러·고지연 트레이스를 보존하려면 span을 Collector로 모두 보낸 뒤 tail sampling합니다.**

---

## 참고 자료

[^otel-what]: [OpenTelemetry Docs, "What is OpenTelemetry?"](https://opentelemetry.io/docs/what-is-opentelemetry/)
[^otel-agent]: [OpenTelemetry Docs, "Agent deployment pattern"](https://opentelemetry.io/docs/collector/deploy/agent/)
[^otel-gateway]: [OpenTelemetry Docs, "Gateway deployment pattern"](https://opentelemetry.io/docs/collector/deploy/gateway/)
[^prom-overview]: [Prometheus Docs, "Overview"](https://prometheus.io/docs/introduction/overview/)
[^prom-types]: [Prometheus Docs, "Metric types"](https://prometheus.io/docs/concepts/metric_types/)
[^prom-histograms]: [Prometheus Docs, "Histograms and summaries"](https://prometheus.io/docs/practices/histograms/)
[^prom-instrumentation]: [Prometheus Docs, "Instrumentation"](https://prometheus.io/docs/practices/instrumentation/)
[^sre-monitoring]: [Google SRE Book, "Monitoring Distributed Systems"](https://sre.google/sre-book/monitoring-distributed-systems/)
[^alertmanager]: [Prometheus Docs, "Alertmanager"](https://prometheus.io/docs/alerting/latest/alertmanager/)
[^loki-overview]: [Grafana Loki Docs, "Loki overview"](https://grafana.com/docs/loki/latest/get-started/overview/)
[^otel-context]: [OpenTelemetry Docs, "Context propagation"](https://opentelemetry.io/docs/concepts/context-propagation/)
[^otel-sampling]: [OpenTelemetry Docs, "Sampling"](https://opentelemetry.io/docs/concepts/sampling/)
