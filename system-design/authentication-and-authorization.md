---
title: 인증과 인가 (Authentication & Authorization)
description: 세션과 토큰의 차이, OAuth 2.0 Authorization Code + PKCE, 브라우저 토큰 저장, 권한 판단 위치 등 인증·인가 설계 핵심을 다룹니다.
parent: 시스템 디자인
nav_order: 19
---

# 인증과 인가 (Authentication & Authorization)

## 목차

- [인증과 인가를 왜 같이 묻는가](#인증과-인가를-왜-같이-묻는가)
- [인증과 인가는 다른 문제다](#인증과-인가는-다른-문제다)
- [Session 기반 인증](#session-기반-인증)
- [JWT 기반 인증](#jwt-기반-인증)
  - [JWT를 쓸 때 놓치기 쉬운 점](#jwt를-쓸-때-놓치기-쉬운-점)
- [OAuth 2.0과 OIDC](#oauth-20과-oidc)
  - [Authorization Code와 PKCE 흐름](#authorization-code와-pkce-흐름)
  - [지금 권장되는 방식과 피해야 할 방식](#지금-권장되는-방식과-피해야-할-방식)
  - [ID Token과 Access Token](#id-token과-access-token)
- [토큰 수명과 갱신 전략](#토큰-수명과-갱신-전략)
- [브라우저에서 토큰을 어디에 둘까](#브라우저에서-토큰을-어디에-둘까)
- [인가 모델: RBAC, ABAC, ReBAC](#인가-모델-rbac-abac-rebac)
- [Edge와 서비스의 책임 분리](#edge와-서비스의-책임-분리)
- [트레이드오프](#트레이드오프)
- [면접 포인트](#면접-포인트)
- [참고 자료](#참고-자료)

---

## 인증과 인가를 왜 같이 묻는가

백엔드 면접에서 이 주제는  
"JWT를 써봤는가"보다 **누구인지 확인하고, 무엇을 할 수 있는지 어디서 판단할 것인가**를 보는 질문에 가깝습니다.

보통 다음 질문으로 이어집니다.

- session과 token 중 무엇을 왜 선택하는가
- SPA나 모바일 앱에서 OAuth를 어떻게 쓰는가
- 브라우저에서 토큰을 어디에 저장하는가
- 권한 판단을 gateway에서 할지, 서비스에서 할지
- 토큰 탈취나 만료는 어떻게 다룰 것인가

즉, 이 문서의 핵심은  
**인증 수단 자체보다 신원 확인과 권한 판단의 경계를 설계할 수 있는가**입니다.

이 문서는 인증·인가의 설계 선택을 다룹니다. 신뢰 경계, 암호화, 비밀 관리 같은 보안 전반은 [보안 설계 (Security Design)](security-design.md),  
API 경계는 [API 설계 (API Design)](api-design.md),  
클라우드 앞단 처리는 [API Gateway와 Edge 패턴 (API Gateway and Edge Patterns)](../cloud/api-gateway-and-edge-patterns.md) 과 같이 보면 좋습니다.

---

## 인증과 인가는 다른 문제다

둘은 항상 같이 나오지만 질문이 다릅니다.

| **구분** | **질문** | **예시** | **실패 시 결과** |
| --- | --- | --- | --- |
| 인증 (Authentication) | 너는 누구인가 | 로그인 여부, 토큰 유효성, 세션 확인 | 신원 위조 |
| 인가 (Authorization) | 무엇을 할 수 있는가 | 이 주문 수정 가능 여부, 관리자 기능 접근 여부 | 권한 상승, 남의 데이터 조회 |

면접에서는 "토큰 검증으로 권한까지 확인한다"처럼 뭉뚱그리기보다  
**인증은 신원 확인, 인가는 자원별 허용 판단**으로 나눠 설명합니다.

---

## Session 기반 인증

session 기반 인증은 서버가 로그인 상태를 저장하고,  
클라이언트는 session ID만 쿠키로 전달하는 방식입니다.

- **장점:** 서버가 상태를 쥐고 있어 강제 로그아웃과 세션 회수가 쉽고, 권한 변경도 바로 반영됩니다.
- **단점:** 서버 측 상태 저장이 필요하고, 다중 인스턴스 환경에서는 Redis 같은 공유 세션 저장소가 필요합니다.
- **적합한 경우:** 웹 중심 서비스, 강한 세션 제어가 필요한 금융·관리 도구

session을 "옛날 방식"으로 깎아내리기보다  
**웹 중심 서비스나 강한 세션 제어가 필요한 환경에서는 여전히 유효하다**고 설명하는 편이 정확합니다.

---

## JWT 기반 인증

JWT(JSON Web Token)는  
토큰 안에 클레임을 담고 서명으로 위변조 여부를 검증하는 토큰 형식입니다.

- **장점:** 여러 서비스가 공개 키만으로 독립 검증할 수 있어 무상태 API, 모바일, gateway 앞단 처리와 잘 맞습니다.
- **단점:** 발급된 토큰을 만료 전에 즉시 회수하기 어렵고, 클레임에 담긴 권한은 토큰이 살아 있는 동안 갱신되지 않습니다.
- **주의점:** 토큰 크기가 요청마다 붙고, 클레임이 많을수록 노출 범위도 넓어집니다.

"JWT가 더 현대적이다"가 아니라  
**분산 환경과 독립 검증에는 유리하지만, 회수와 실시간 권한 반영은 따로 설계해야 한다**고 설명합니다.

### JWT를 쓸 때 놓치기 쉬운 점

꼬리질문으로 자주 나오는 함정은 다음 세 가지입니다.

1. **서명이지 암호화가 아니다**
   - 일반적인 JWT(JWS)는 Base64URL로 인코딩만 되어 있어 누구나 payload를 읽을 수 있습니다.
   - 그래서 "JWT에 사용자 정보를 넣어도 되나요?"에는 **식별자와 최소 클레임만 넣고, 개인정보나 비밀은 넣지 않는다**고 답합니다.
2. **검증 쪽이 알고리즘을 정한다**
   - 토큰 헤더의 `alg` 값을 그대로 믿으면 `alg: none`이나 알고리즘 바꿔치기 공격에 노출됩니다.
   - JWT BCP(RFC 8725)는 검증 측이 허용 알고리즘 목록을 지정하고 그 밖의 알고리즘은 쓰지 않도록 권고합니다.[^rfc8725]
3. **서명만 맞는다고 끝이 아니다**
   - `exp`(만료), `iss`(발급자), `aud`(대상)를 함께 검증해야 다른 서비스용으로 발급된 토큰을 재사용하는 공격을 막을 수 있습니다.[^rfc8725]

---

## OAuth 2.0과 OIDC

면접에서는 JWT와 OAuth를 같은 것으로 말하면 흐려집니다.

- **JWT:** 토큰 형식
- **OAuth 2.0:** 제3자 앱에 권한을 위임하는 인가 프레임워크
- **OIDC (OpenID Connect):** OAuth 위에 "로그인한 사용자가 누구인지"를 표준화한 인증 계층

대표 상황은 소셜 로그인, 외부 클라이언트의 API 접근 위임, 사내 SSO입니다.

### Authorization Code와 PKCE 흐름

grant type을 전부 외울 필요는 없지만, 기본 흐름 하나는 순서대로 설명할 수 있어야 합니다. 현재 SPA, 모바일, 서버 앱 모두의 기본값은 **Authorization Code + PKCE**입니다.[^rfc9700][^rfc7636]

1. 클라이언트가 무작위 `code_verifier`를 만들고, 그 해시값인 `code_challenge`(S256)를 계산합니다.
2. 사용자를 인가 서버로 리다이렉트하면서 `code_challenge`를 함께 보냅니다.
3. 사용자가 로그인하고 동의하면, 인가 서버는 짧게 쓰고 버리는 **authorization code**를 리다이렉트 URI로 돌려줍니다.
4. 클라이언트는 code와 원본 `code_verifier`를 토큰 엔드포인트에 보내 access token(필요하면 refresh token, ID token)으로 교환합니다.
5. 인가 서버는 `code_verifier`의 해시가 처음 받은 `code_challenge`와 같은지 확인합니다.

**왜 PKCE가 필요한가?** SPA나 모바일 앱은 client secret을 안전하게 숨길 수 없는 public client입니다. 중간에 authorization code가 탈취되더라도 공격자는 `code_verifier`를 모르므로 토큰으로 교환할 수 없습니다.

### 지금 권장되는 방식과 피해야 할 방식

OAuth 2.0 보안 BCP(RFC 9700, 2025)는 초기 OAuth 2.0 관행 중 일부를 명시적으로 막았습니다.[^rfc9700]

| **방식** | **현재 권고** | **이유** |
| --- | --- | --- |
| Authorization Code + PKCE | public client는 PKCE 필수, confidential client도 권장 | code 탈취와 주입 공격 방지 |
| Implicit grant | 사용하지 않는 쪽(SHOULD NOT) | access token이 URL로 전달되어 유출 경로가 많음 |
| Resource Owner Password Credentials | 사용 금지(MUST NOT) | 클라이언트가 사용자 비밀번호를 직접 받음 |
| Client Credentials | 서비스 간 호출에 사용 | 사용자 없이 서비스 자체의 권한으로 호출 |

OAuth 2.1은 이런 권고를 하나로 묶어 PKCE를 기본 필수로 두고 implicit과 password grant를 제외한 IETF **초안**입니다. 아직 RFC가 아니므로 면접에서는 "OAuth 2.1 초안 방향"으로 소개하면 충분합니다.[^oauth21]

### ID Token과 Access Token

OIDC를 쓰면 토큰이 두 종류 나오는데, 용도가 다릅니다.[^oidc-core]

| **항목** | **ID Token** | **Access Token** |
| --- | --- | --- |
| 받는 쪽 | 클라이언트 앱 (`aud` = client ID) | 리소스 서버(API) |
| 목적 | 로그인한 사용자가 누구인지 확인 | API 호출 권한 증명 |
| 형식 | 항상 JWT | JWT일 수도, 불투명한 문자열일 수도 있음 |

그래서 "ID Token으로 API를 호출해도 되나요?"에는 **아니요, API 호출에는 Access Token을 쓰고 ID Token은 클라이언트가 로그인 결과를 확인하는 용도입니다**라고 답합니다.

---

## 토큰 수명과 갱신 전략

인증 설계에서 중요한 것은 발급보다 수명 관리입니다.

| **항목** | **짧은 Access Token** | **긴 Access Token** |
| --- | --- | --- |
| 장점 | 탈취 피해 범위 축소 | 재로그인/재발급 부담 감소 |
| 주의점 | refresh 설계 필요 | 권한 변경 반영과 회수 어려움 |

보통은 다음 순서로 설명합니다.

- **access token은 짧게:** 수 분~수십 분 단위로 두고, 회수가 어려운 단점을 짧은 수명으로 상쇄합니다.
- **refresh token rotation:** refresh token을 쓸 때마다 새 것으로 바꾸고 이전 것은 폐기합니다. 이미 폐기된 refresh token이 다시 들어오면 탈취로 보고 해당 토큰 계열 전체를 무효화합니다.
- **sender-constrained token:** DPoP(RFC 9449)나 mTLS로 토큰을 특정 클라이언트 키에 묶어, 토큰만 훔쳐서는 쓸 수 없게 만듭니다.[^rfc9449]
- **고위험 동작은 재인증:** 결제, 비밀번호 변경 같은 동작은 MFA나 패스키(WebAuthn)처럼 피싱에 강한 수단으로 다시 확인합니다.

RFC 9700은 public client의 refresh token에 rotation 또는 sender-constrained 중 하나를 적용하도록 요구합니다.[^rfc9700]

"토큰 만료 시간을 둡니다"에서 멈추지 않고  
**사용자 경험과 탈취 피해 범위를 같이 보고 수명과 회수 수단을 설계한다**고 답합니다.

---

## 브라우저에서 토큰을 어디에 둘까

"SPA에서 access token을 어디에 저장하나요?"는 단골 꼬리질문입니다. 핵심은 **XSS가 터졌을 때 토큰이 브라우저 JavaScript에 노출되는가**입니다.

브라우저 앱용 OAuth BCP(RFC 10017)는 다음 세 구조를 보안 강도 순으로 정리합니다.[^rfc10017]

| **구조** | **토큰 위치** | **장점** | **대가** |
| --- | --- | --- | --- |
| BFF (Backend for Frontend) | 서버가 모든 토큰 보관, 브라우저는 HttpOnly·Secure·SameSite 세션 쿠키만 보유 | XSS로 토큰을 직접 훔칠 수 없음, 가장 강한 구조 | 백엔드 서버 운영, CSRF 방어 필요 |
| Token-mediating backend | refresh token은 서버, access token은 브라우저 | BFF보다 가벼움 | access token은 여전히 스크립트로 탈취 가능 |
| 브라우저 단독 클라이언트 | 브라우저 메모리나 저장소 | 서버 없이 단순함 | XSS 시 노출, PKCE 필수, DPoP로 유출 피해는 줄일 수 있지만 XSS를 완전히 막지는 못함 |

면접에서는 다음 흐름으로 정리하면 됩니다.

- `localStorage`는 같은 출처의 모든 스크립트가 읽을 수 있어 XSS 한 번에 토큰이 유출됩니다.
- HttpOnly 쿠키는 스크립트가 읽지 못하는 대신 브라우저가 자동으로 붙여 보내므로 CSRF 방어(SameSite, CSRF 토큰)를 같이 설계해야 합니다.
- 민감한 데이터를 다루는 서비스라면 **BFF로 토큰을 서버에 두고 브라우저에는 세션 쿠키만 주는 구조**가 기본 권고입니다.

---

## 인가 모델: RBAC, ABAC, ReBAC

인가 설계에서는 권한 모델을 어떤 기준으로 잡는지도 중요합니다.

| **모델** | **의미** | **잘 맞는 경우** | **대가** |
| --- | --- | --- | --- |
| RBAC | 역할 기반 권한 제어 | 관리자/운영자/일반 사용자 구분 | 역할 폭증, 자원별 조건 표현 한계 |
| ABAC | 속성 기반 권한 제어 | 부서, 리소스 등급, 시간/위치 조건이 많을 때 | 정책이 복잡해지고 디버깅이 어려움 |
| ReBAC | 관계 기반 권한 제어 | 문서 공유, 폴더 상속, 조직 계층 | 관계 그래프 저장소와 조회 비용 |

RBAC는 단순하고 운영이 쉬운 편입니다. 하지만 같은 역할 안에서도 리소스 소유자가 다르거나, 국가·요금제·데이터 등급 같은 속성이 섞이면 역할만으로는 표현하기 어렵습니다. Google Docs처럼 "이 문서를 공유받은 사람과 상위 폴더 편집자"를 다뤄야 하면 관계 기반 모델(ReBAC)이 자연스럽습니다.

"RBAC가 더 쉽습니다"에서 멈추지 않고,  
**기본은 RBAC로 두고 자원 조건은 소유권 검사, ABAC, ReBAC로 보완한다**고 설명합니다.

---

## Edge와 서비스의 책임 분리

많이 나오는 질문은 "gateway에서 어디까지 판단할 것인가"입니다.

보통 다음처럼 나누면 설명이 깔끔합니다.

- **edge / gateway:** 토큰 존재 여부, 서명 검증, 만료·issuer·audience 확인, 공통 정책
- **서비스:** 이 사용자가 이 자원에 접근 가능한가, 이 역할이 이 도메인 행위를 수행 가능한가

즉, **앞단은 신원 확인과 공통 정책, 서비스는 자원별 세밀한 인가**로 나눕니다.

서비스 쪽 인가가 빠지면 "로그인은 했지만 남의 주문 ID를 넣으면 조회되는" 객체 수준 인가 실패(BOLA)가 생깁니다. 이 취약점은 OWASP API Security Top 10(2023) 1위이며,[^owasp-api-top10] [보안 설계 (Security Design)](security-design.md)의 API 보안 섹션과 이어집니다.

반대로 이 경계가 흐려져 gateway가 모든 권한을 판단하면 다음 문제가 생깁니다.

- gateway가 비대해짐
- 도메인 규칙이 앞단에 새어 나감
- 권한 로직 변경이 더 어려워짐

---

## 트레이드오프

| **선택** | **장점** | **주의점** |
| --- | --- | --- |
| Session 기반 | 강한 제어, 회수 쉬움 | 상태 저장과 확장성 부담 |
| JWT 기반 | 분산 검증과 API 친화적 | 회수와 권한 변경 반영 난이도 |
| BFF + 쿠키 세션 | 브라우저에 토큰 미노출 | 백엔드 운영과 CSRF 방어 필요 |
| RBAC 중심 | 단순하고 운영 쉬움 | 세밀한 자원 조건 표현 한계 |
| ABAC / ReBAC 확대 | 유연한 정책 표현 | 정책 복잡도와 디버깅 비용 증가 |

"JWT가 좋다" 혹은 "Session이 안전하다"로 결론 내리기보다  
**서비스 형태, 권한 변경 빈도, 클라이언트 종류, 운영 복잡도에 따라 선택이 달라진다**고 정리합니다.

---

## 면접 포인트

- **인증과 인가는 다른 문제이며, 신원 확인과 자원별 허용 판단을 나눠 설명해야 합니다.**
- **session과 JWT는 우열이 아니라 회수 용이성과 독립 검증 사이의 트레이드오프입니다.**
- **JWT는 서명이지 암호화가 아니므로 민감정보를 넣지 않고, 검증 측이 허용 알고리즘과 `exp`·`iss`·`aud`를 확인합니다.**
- **OAuth의 기본 흐름은 Authorization Code + PKCE이고, implicit은 지양하며 password grant는 쓰지 않습니다.**
- **ID Token은 클라이언트의 로그인 확인용, Access Token은 API 호출용입니다.**
- **브라우저 앱은 BFF로 토큰을 서버에 두는 구조가 가장 안전하며, refresh token은 rotation이나 sender-constrained로 보호합니다.**
- **edge는 공통 인증, 서비스는 자원별 인가라는 경계를 지켜야 BOLA를 막을 수 있습니다.**

---

## 참고 자료

[^rfc7636]: [RFC 7636, "Proof Key for Code Exchange by OAuth Public Clients"](https://www.rfc-editor.org/rfc/rfc7636)
[^rfc8725]: [RFC 8725, "JSON Web Token Best Current Practices"](https://www.rfc-editor.org/rfc/rfc8725)
[^rfc9449]: [RFC 9449, "OAuth 2.0 Demonstrating Proof of Possession (DPoP)"](https://www.rfc-editor.org/rfc/rfc9449)
[^rfc9700]: [RFC 9700, "Best Current Practice for OAuth 2.0 Security"](https://www.rfc-editor.org/rfc/rfc9700)
[^rfc10017]: [RFC 10017, "OAuth 2.0 for Browser-Based Applications"](https://www.rfc-editor.org/info/rfc10017)
[^oauth21]: [IETF Internet-Draft, "The OAuth 2.1 Authorization Framework"](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/)
[^owasp-api-top10]: [OWASP API Security Project, "OWASP Top 10 API Security Risks – 2023"](https://api-security.owasp.org/editions/2023/en/0x11-t10)
[^oidc-core]: [OpenID Foundation, "OpenID Connect Core 1.0"](https://openid.net/specs/openid-connect-core-1_0.html)
