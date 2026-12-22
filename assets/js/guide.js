(function () {
  // Opens with a quoted question or remark from the interviewer: “…나요?”, “…납니다.”
  const QUESTION = /^“[^”]{5,}[?.]”/;
  // A candidate's own line: “…부터 시작하겠습니다.”
  const ANSWER = /^“[^”]*겠습니다\.”/;

  function markQuestions(main) {
    main.querySelectorAll("p, li").forEach((block) => {
      const text = block.textContent.trim();
      const previous = block.previousElementSibling;
      // The hook leads from what came before, so an opening question gets none.
      const opensSection =
        block.matches("p") && previous && previous.matches("h2, h3, h4");

      if (QUESTION.test(text) && !ANSWER.test(text) && !opensSection) {
        block.classList.add("is-question");
      }
    });
  }

  function markGroups(toc) {
    toc.querySelectorAll(":scope > li").forEach((item) => {
      if (!item.querySelector(":scope > a") && item.querySelector(":scope > ul")) {
        item.classList.add("is-group");
      }
    });
  }

  // Highlights the section being read in the contents rail.
  function followSections(toc) {
    const entries = Array.from(toc.querySelectorAll('a[href^="#"]'))
      .map((link) => ({
        link,
        heading: document.getElementById(
          decodeURIComponent(link.getAttribute("href").slice(1)),
        ),
      }))
      .filter((entry) => entry.heading);
    let current = null;
    let scheduled = false;

    // A heading the reader jumped to wins while it is at the top, or on screen when
    // the page can't scroll any further. Otherwise the last heading passed.
    function findCurrent() {
      const top = (entry) => entry.heading.getBoundingClientRect().top;
      const atEnd =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 2;
      const target = entries.find(
        (entry) => entry.link.hash === window.location.hash,
      );

      if (target) {
        const y = top(target);
        if (Math.abs(y) < 8 || (atEnd && y >= 0 && y < window.innerHeight)) {
          return target;
        }
      }
      if (atEnd) {
        return entries[entries.length - 1];
      }
      return entries.filter((entry) => top(entry) <= 100).pop();
    }

    function update() {
      scheduled = false;
      const next = findCurrent();

      if (next === current) {
        return;
      }
      if (current) {
        current.link.classList.remove("is-current");
        current.link.removeAttribute("aria-current");
      }
      current = next;
      if (!current) {
        return;
      }
      current.link.classList.add("is-current");
      current.link.setAttribute("aria-current", "location");
      if (toc.scrollHeight > toc.clientHeight) {
        toc.scrollTop = current.link.offsetTop - toc.clientHeight / 2;
      }
    }

    function schedule() {
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(update);
      }
    }

    window.addEventListener("scroll", schedule, { passive: true });
    // At the end of a page a jump may not scroll at all.
    window.addEventListener("hashchange", schedule);
    update();
  }

  document.addEventListener("DOMContentLoaded", () => {
    const main = document.querySelector("#main-content main");
    const root = document.documentElement;
    const toc = document.querySelector("#목차 + ul");

    if (main && root.classList.contains("is-article")) {
      markQuestions(main);
    }
    if (toc && root.classList.contains("is-article")) {
      followSections(toc);
    }
    if (toc && root.classList.contains("is-category")) {
      markGroups(toc);
    }
  });
})();
