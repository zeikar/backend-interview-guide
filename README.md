---
title: 백엔드 개발자 면접 가이드
description: 백엔드 면접 질문을 데이터베이스, 데이터 플랫폼, 클라우드와 인프라, 시스템 디자인, 프로그래밍 다섯 카테고리로 나누고, 대규모 트래픽 서비스 기준의 답변 흐름으로 설명하는 한국어 가이드입니다.
nav_exclude: true
permalink: /
---

# 백엔드 개발자 면접 가이드

[![License: CC BY 4.0](https://img.shields.io/badge/License-CC%20BY%204.0-lightgrey.svg)](https://creativecommons.org/licenses/by/4.0/)
[![GitHub](https://img.shields.io/github/stars/zeikar/backend-interview-guide?style=social)](https://github.com/zeikar/backend-interview-guide)

<div class="guide-hero">
  <p class="guide-eyebrow">Backend Interview Guide</p>
  <p>대규모 트래픽을 처리하는 백엔드 시스템을 기준으로, 면접에서 자주 마주치는 주제를 카테고리별로 정리했습니다. 데이터베이스, 데이터 플랫폼, 클라우드와 인프라, 시스템 디자인, 프로그래밍을 한 흐름으로 훑을 수 있게 구성했습니다.</p>
</div>

한국어로 된 경력 개발자 면접 자료가 부족하여 개인 공부 겸 만들어 보았습니다. 문서는 Codex, Claude Code, Harness를 활용해 병렬로 작성·리뷰한 뒤 최종 검토를 거쳐 정리하였습니다.

오타나 고칠 내용, 추가할 내용이 있으면 언제든지 [PR](https://github.com/zeikar/backend-interview-guide/pulls) 부탁드립니다.

<div class="guide-grid">
  <a class="guide-card" href="database/">
    <div>
      <strong>데이터베이스</strong>
      <span>데이터 모델링, 트랜잭션, 캐싱, NoSQL, 최적화</span>
    </div>
  </a>
  <a class="guide-card" href="data-platform/">
    <div>
      <strong>데이터 플랫폼</strong>
      <span>OLTP와 OLAP, CDC와 Outbox, 하둡, 스트림 처리</span>
    </div>
  </a>
  <a class="guide-card" href="cloud/">
    <div>
      <strong>클라우드와 인프라</strong>
      <span>Kubernetes, 서버리스, 배포·운영, 메시징과 서비스 간 통신</span>
    </div>
  </a>
  <a class="guide-card" href="system-design/">
    <div>
      <strong>시스템 디자인</strong>
      <span>확장성, 캐싱, 로드 밸런싱, 멀티 테넌시, 보안 설계</span>
    </div>
  </a>
  <a class="guide-card" href="programming/">
    <div>
      <strong>프로그래밍</strong>
      <span>언어, 자료구조, 알고리즘, 네트워크, 운영체제, 동시성, 테스트와 품질</span>
    </div>
  </a>
</div>

<div class="guide-section">
  <p class="guide-eyebrow">How To Use</p>
  <p>처음부터 전부 읽기보다 지원 포지션과 면접 스타일에 맞춰 카테고리별로 들어가는 편이 좋습니다. 설계형 면접이 많다면 시스템 디자인부터, 운영 역량을 보는 면접이 많다면 데이터베이스, 클라우드와 인프라부터 보는 식으로 접근하면 됩니다.</p>
</div>

## 목차

- [데이터베이스](database/README.md)
- [데이터 플랫폼](data-platform/README.md)
- [클라우드와 인프라](cloud/README.md)
- [시스템 디자인](system-design/README.md)
- [프로그래밍](programming/README.md)

## 같이 보면 좋은 자료

- [system-design-primer](https://github.com/donnemartin/system-design-primer)
- [LeetCode](https://leetcode.com/)

## 라이선스

이 저장소의 콘텐츠는 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 라이선스로 배포됩니다. 자유롭게 공유·변형할 수 있으며, 출처만 표시해 주세요.
