if (typeof navigator.clipboard?.writeText === "function") {
  const buttonTemplate = document.getElementById("copy-code-button").content;
  const status = document.createElement("div");
  status.className = "copy-status";
  status.setAttribute("role", "status");
  document.body.append(status);

  for (const code of document.querySelectorAll(".prose pre > code")) {
    const pre = code.parentElement;
    const block = document.createElement("div");
    block.className = "code-block";
    pre.before(block);
    block.append(pre);

    const button = buttonTemplate.firstElementChild.cloneNode(true);
    block.prepend(button);

    let resetFeedback;
    let copying = false;
    button.addEventListener("click", async () => {
      if (copying) return;
      copying = true;
      clearTimeout(resetFeedback);
      status.textContent = "";

      try {
        await navigator.clipboard.writeText(code.textContent);
        button.dataset.state = "success";
        button.title = "Copied";
        status.textContent = "Code copied to clipboard.";
      } catch {
        button.dataset.state = "error";
        button.title = "Copy failed";
        status.textContent = "Copy failed. Select the code to copy it manually.";
      } finally {
        copying = false;
        resetFeedback = setTimeout(() => {
          button.dataset.state = "idle";
          button.title = "Copy code";
        }, 2000);
      }
    });
  }
}
