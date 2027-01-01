/* The contact form. See api/contact.mjs for how the check works. */
(function () {
  var form = document.getElementById("contact"), robot = form.elements.robot, button = form.querySelector("button"), told = document.getElementById("told"), state = document.getElementById("robot-state");
  // tried: what was last sent with this puzzle. A puzzle can save one message only.
  var solved = null, working = null, tried = null;

  function tell(text, field) {
    told.textContent = text;
    told.hidden = !text;
    Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (x) { x.removeAttribute("aria-invalid"); });
    if (field && form.elements[field]) { form.elements[field].setAttribute("aria-invalid", "true"); form.elements[field].focus(); }
  }

  async function solve() {
    var r = await fetch("/api/contact", { cache: "no-store" }), p = await r.json();
    if (!r.ok) throw new Error(p.error);
    var code = new TextEncoder(), goal = p.goal;
    for (var start = 0; start < p.most; start += 500) {
      var batch = [];
      for (var n = start; n < start + 500 && n < p.most; n++) batch.push(crypto.subtle.digest("SHA-256", code.encode(p.salt + n)));
      var done = await Promise.all(batch);
      for (var i = 0; i < done.length; i++) {
        var b = new Uint8Array(done[i]), hex = "";
        for (var j = 0; j < b.length; j++) hex += (b[j] < 16 ? "0" : "") + b[j].toString(16);
        if (hex === goal) return { salt: p.salt, goal: goal, sign: p.sign, answer: start + i };
      }
    }
    throw new Error("Please tick the box again.");
  }

  function check() {
    solved = null;
    tried = null;
    if (!robot.checked) { state.textContent = ""; return; }
    state.textContent = "Checking…";
    var mine = working = solve().then(function (s) {
      if (mine === working) { solved = s; state.textContent = "Done, thank you."; }
      return s;
    }).catch(function (e) {
      if (mine === working) { robot.checked = false; state.textContent = ""; tell(e.message && e.message.length < 120 && !/fetch|JSON/i.test(e.message) ? e.message : "The check didn't finish. Please tick the box again."); }
    });
  }
  robot.addEventListener("change", check);

  form.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    tell("");
    var f = form.elements;
    if (!f.name.value.trim()) return tell("Please add your name.", "name");
    if (!f.email.validity.valid || !f.email.value) return tell("Please check your email address.", "email");
    if (f.message.value.trim().length < 10) return tell("Please tell us a little more.", "message");
    if (!robot.checked) return tell("Please tick the box to show you're not a robot.", "robot");
    button.disabled = true;
    button.textContent = "Sending…";
    try {
      var words = JSON.stringify([f.name.value, f.email.value, f.org.value, f.topic.value, f.message.value]);
      // The last try may have been saved without us hearing back. The same words are safe to send again, but
      // changed words need a new puzzle, or the old message would be kept and the change lost.
      if (tried !== null && tried !== words) check();
      if (!solved) await working;
      if (!solved) return;
      tried = words;
      var r = await fetch("/api/contact", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: f.name.value, email: f.email.value, org: f.org.value, topic: f.topic.value, message: f.message.value, website: f.website.value, puzzle: solved }),
      });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) {
        if (d.fix === "robot") { robot.checked = false; check(); }
        return tell(d.error || "Your message didn't go through. Please try again in a few minutes.", d.fix);
      }
      form.hidden = true;
      var ok = document.getElementById("sent");
      ok.hidden = false;
      ok.querySelector("b").textContent = f.email.value.trim();
      ok.focus();
    } catch (e) {
      tell("Your message didn't go through. Check your connection and try again. What you wrote is still here.");
    } finally {
      button.disabled = false;
      button.textContent = "Send";
    }
  });

  // Only now can the form be sent: without this script it would do nothing useful.
  button.disabled = false;

  // Links elsewhere on the site can choose the topic: /contact?about=security
  var about = new URLSearchParams(location.search).get("about");
  if (about && form.elements.topic.querySelector('option[value="' + about.replace(/[^a-z]/g, "") + '"]')) form.elements.topic.value = about.replace(/[^a-z]/g, "");
})();
