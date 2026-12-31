/* ============================================================
   Prices, from the catalogue that charges them.

   This site used to hardcode A$99/199/499. The API returned USD 59/149/299.
   Stripe charged A$89/229/799. Three price lists, none agreeing, on the page
   where a customer decides what to pay — and the site's copy was the only one
   a customer ever saw.

   So nothing here is written down. Every figure, every plan name and the
   availability of the trial come from demo.sanctumboard.com/api/plans, which
   reads the same table checkout charges from. A shopfront that keeps its own
   copy of the prices is how that happened, and the only fix that holds is not
   keeping one.

   IF THE FETCH FAILS we show a link, never a number. A stale price is worse
   than no price: one of them is an inconvenience, the other is quoting a
   figure we will not honour.
   ============================================================ */

(function () {
  "use strict";

  var API = "https://demo.sanctumboard.com/api/plans";
  var START = "https://demo.sanctumboard.com/start";

  var el = function (id) { return document.getElementById(id); };

  function money(n) {
    return "A$" + Number(n).toLocaleString("en-AU", {
      minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2
    });
  }

  /** The saving, computed from the two real numbers rather than asserted. */
  function saving(p) {
    if (!p.priceAudMonth || !p.priceAudYear) return null;
    var full = p.priceAudMonth * 12;
    if (full <= p.priceAudYear) return null;
    return Math.round(((full - p.priceAudYear) / full) * 100);
  }

  function add(parent, tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  /**
   * What the plan includes, from the same rows the product enforces.
   *
   * Only what this plan adds to the one before it: four near-identical lists
   * hide the difference somebody is trying to find. If a plan ever stops
   * containing everything in the one below, it lists all of its own instead.
   */
  function featureList(card, p, previous) {
    var features = p.features || [];
    if (!features.length) return;
    var has = function (list, key) { return list.some(function (f) { return f.key === key; }); };
    var before = (previous && previous.features) || [];
    var builds = before.length > 0 && before.every(function (f) { return has(features, f.key); });
    if (builds) add(card, "p", "plan__builds", "Everything in " + previous.displayName + ", plus:");
    var ul = document.createElement("ul");
    ul.className = "plan__features";
    features.forEach(function (f) {
      if (builds && has(before, f.key)) return;
      // A paid extra must never read as included.
      var extra = f.addonPriceAud != null;
      var li = add(ul, "li", extra ? "plan__extra" : "", extra
        ? "Optional: " + f.name + ", " + money(f.addonPriceAud) + "/mo ex GST" : f.name);
      if (f.soon) { li.appendChild(document.createTextNode(" ")); add(li, "span", "tag", "Coming soon"); }
    });
    card.appendChild(ul);
  }

  function planCard(p, term, trial, previous) {
    var card = document.createElement("div");
    card.className = "plan" + (p.key === "professional" ? " plan--feature" : "");

    var h = document.createElement("h3");
    h.textContent = p.displayName;
    card.appendChild(h);

    // A tier we set up by hand must never show a price and a Buy button — the
    // signup route turns that into "we'll be in touch", which reads as a
    // failure when the page has just quoted a figure and taken a click.
    if (p.selfServe === false) {
      var talk = document.createElement("p");
      talk.className = "plan__price plan__price--talk";
      talk.textContent = "Let's talk";
      card.appendChild(talk);
    } else {
      var annual = term === "year" && p.priceAudYear;
      var amount = annual ? p.priceAudYear : p.priceAudMonth;
      var price = document.createElement("p");
      price.className = "plan__price";
      if (amount == null) {
        price.textContent = "—";
      } else {
        price.appendChild(document.createTextNode(money(amount)));
        var per = document.createElement("span");
        per.textContent = annual ? "/year" : "/mo";
        price.appendChild(per);
      }
      card.appendChild(price);

      // GST is exclusive on every Stripe Price and immutable there, so a
      // figure shown without "ex GST" is simply the wrong number.
      var tax = document.createElement("p");
      tax.className = "plan__tax";
      tax.textContent = "ex GST";
      var s = saving(p);
      if (annual && s) tax.textContent = "ex GST · save " + s + "%";
      card.appendChild(tax);
    }

    if (p.blurb) {
      var blurb = document.createElement("p");
      blurb.textContent = p.blurb;
      card.appendChild(blurb);
    }

    if (p.includedCredits) {
      var cr = document.createElement("p");
      cr.className = "plan__credits";
      cr.textContent = p.includedCredits.toLocaleString() + " AI credits a month";
      card.appendChild(cr);
    }

    featureList(card, p, previous);

    var cta = document.createElement("a");
    cta.className = "btn btn--small " + (p.key === "professional" ? "btn--solid" : "btn--ghost");
    if (p.selfServe === false) {
      cta.href = START + "?plan=" + encodeURIComponent(p.key);
      cta.textContent = "Talk to us";
    } else if (trial && trial.open) {
      // The trial is the CTA wherever it is available. Somebody who can have
      // the whole product for thirty days without a card should not be asked
      // to choose a billing term first.
      cta.href = START + "?plan=" + encodeURIComponent(p.key) + "&trial=1";
      cta.textContent = "Start free trial";
    } else {
      cta.href = START + "?plan=" + encodeURIComponent(p.key) + "&term=" + term;
      cta.textContent = "Get started";
    }
    card.appendChild(cta);

    return card;
  }

  /**
   * The hero and nav buttons, which are the loudest promise on the page.
   *
   * They were written into the HTML as "Start free — 30 days, no card" and
   * gated on nothing, so they went on saying it while trials_open was false
   * and the signup they led to refused. The trial bar was gated all along —
   * fixing only the bar still left the biggest button on the page advertising
   * a trial that did not exist.
   *
   * So the static HTML now says the SAFE thing, and this upgrades it once the
   * catalogue confirms a trial is running. That ordering is the point: it is
   * called BEFORE the empty-catalogue return below, so a failed or blocked
   * fetch leaves honest wording rather than an unkeepable promise. A promise
   * should have to be earned by a live answer, not merely survive one.
   */
  function applyTrialCtas(data) {
    var trial = data && data.trial;
    var ctas = document.querySelectorAll("[data-cta-trial]");
    Array.prototype.forEach.call(ctas, function (a) {
      var small = a.hasAttribute("data-cta-short");
      if (trial && trial.open) {
        a.textContent = small ? "Start free trial" : "Start your free " + trial.days + "-day trial";
        // The plan is named because the signup page defaults to Essential,
        // where Board memory, the Passport and sealed decisions are switched
        // off: a visitor would not find what this site just showed them.
        a.href = START + "?plan=professional&trial=1";
      } else if (data && !data.signupsOpen) {
        a.textContent = small ? "Early access" : "Request early access";
        a.href = START;
      }
    });
    // Every other mention of the trial. Written hidden into the HTML, so a
    // failed fetch or a closed trial shows none of them.
    if (!trial || !trial.open) return;
    var fill = function (sel, value) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (n) { n.textContent = value; });
    };
    fill("[data-days]", trial.days);
    fill("[data-credits]", Number(trial.credits).toLocaleString());
    Array.prototype.forEach.call(document.querySelectorAll("[data-trial-only]"), function (n) { n.hidden = false; });
  }

  /**
   * Announced and not yet switched on. Each is shown as "Coming soon" on its
   * plans until the feed lists that key, and then the feed's own row takes over.
   */
  var SOON = [
    { key: "paper_helpers", after: "paper_review", name: "Paper helpers for each function",
      description: "Finance, risk, people and more: each drafts a board paper from the writer's own files. Uses AI credits." },
    { key: "own_agents", plans: ["professional", "enterprise"], name: "Create up to 5 AI agents of your own",
      description: "Agents set up for your own board's work." }
  ];
  function addSoon(plans) {
    SOON.forEach(function (s) {
      if (plans.some(function (p) { return (p.features || []).some(function (f) { return f.key === s.key; }); })) return;
      plans.forEach(function (p) {
        if (s.plans && s.plans.indexOf(p.key) < 0) return;
        var list = p.features = p.features || [], at = list.length;
        list.forEach(function (f, i) { if (f.key === s.after) at = i + 1; });
        list.splice(at, 0, { key: s.key, name: s.name, description: s.description, soon: true });
      });
    });
  }

  /**
   * A note that is only true until a plan includes something. It is written
   * visible into the HTML and goes when the plan list shows the feature, so a
   * failed fetch leaves the cautious wording.
   */
  function applyUntil(plans) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-until]"), function (n) {
      var key = n.getAttribute("data-until");
      n.hidden = plans.some(function (p) {
        return (p.features || []).some(function (f) { return f.key === key; });
      });
    });
  }

  /** Every feature against every plan somebody can buy, from the same rows as the cards. */
  function compare(plans) {
    var mount = el("compare");
    if (!mount) return;
    var buyable = plans.filter(function (p) { return p.selfServe !== false; });
    var rows = [];
    buyable.forEach(function (p) {
      (p.features || []).forEach(function (f) {
        if (!rows.some(function (r) { return r.key === f.key; })) rows.push(f);
      });
    });
    if (!rows.length) return;
    // Paid extras last, so nobody has to pick them out of what is included.
    rows = rows.filter(function (r) { return r.addonPriceAud == null; }).concat(rows.filter(function (r) { return r.addonPriceAud != null; }));
    var table = document.createElement("table"), head = table.createTHead().insertRow(), body = table.createTBody();
    add(head, "th", "", "What you get").scope = "col";
    buyable.forEach(function (p) { add(head, "th", "", p.displayName).scope = "col"; });
    function row(name, about, cell) {
      var tr = body.insertRow(), th = add(tr, "th", "", name);
      th.scope = "row";
      if (about) add(th, "small", "", about);
      buyable.forEach(function (p) { var c = cell(p); add(tr, "td", c === "Yes" ? "yes" : "", c); });
    }
    row("Members", "", function () { return "Unlimited"; });
    row("AI credits each month", "", function (p) { return p.includedCredits ? p.includedCredits.toLocaleString() : "No"; });
    rows.forEach(function (r) {
      row(r.name, r.description, function (p) {
        var f = (p.features || []).filter(function (x) { return x.key === r.key; })[0];
        if (!f) return "No";
        if (f.soon) return "Soon";
        return f.addonPriceAud == null ? "Yes" : "Extra, " + money(f.addonPriceAud) + "/mo ex GST";
      });
    });
    mount.appendChild(table);
    el("compare-section").hidden = false;
  }

  function render(data) {
    var plans = (data && data.plans) || [];
    applyTrialCtas(data);
    applyUntil(plans);
    addSoon(plans);
    compare(plans);
    var mount = el("plans");
    if (!mount) return; // Only the home and pricing pages have the price list.
    if (!plans.length) return fallback();

    var toggle = el("term-toggle");
    var note = el("pricing-note");
    var term = "month";

    // Only offer the toggle if some plan can actually be bought annually.
    // /api/plans nulls priceAudYear when no Stripe Price exists, so this is
    // the same fact checkout uses rather than a guess.
    var anyAnnual = plans.some(function (p) { return p.priceAudYear && p.selfServe !== false; });

    function draw() {
      mount.innerHTML = "";
      plans.forEach(function (p, i) { mount.appendChild(planCard(p, term, data.trial, plans[i - 1])); });
      if (toggle) {
        Array.prototype.forEach.call(toggle.querySelectorAll("button"), function (b) {
          var on = b.getAttribute("data-term") === term;
          b.className = "termbtn" + (on ? " termbtn--on" : "");
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
      }
    }

    if (anyAnnual && toggle) {
      toggle.hidden = false;
      Array.prototype.forEach.call(toggle.querySelectorAll("button"), function (b) {
        b.addEventListener("click", function () { term = b.getAttribute("data-term"); draw(); });
      });
    }

    if (note) {
      var prices = "Prices are in Australian dollars and exclude GST, which only Australian boards pay. A board in the United States pays no GST, and its card is charged in US dollars at the day's rate.";
      note.textContent = data.signupsOpen ? prices
        : data.trial && data.trial.open ? "Start with a free trial today. We are opening paid plans to boards a few at a time, and nothing is deleted when a trial ends. " + prices
        : "We are taking on boards a few at a time. Leave your details and we will come to you first.";
    }

    draw();
  }

  /** No numbers. A link to the one page that always knows the real price. */
  function fallback() {
    var mount = el("plans");
    if (!mount) return;
    mount.innerHTML = "";
    var box = document.createElement("div");
    box.className = "plan plan--fallback";
    var h = document.createElement("h3");
    h.textContent = "See current pricing";
    var p = document.createElement("p");
    p.textContent = "Our plans and prices are shown on the signup page, where they are read from the same catalogue we bill from.";
    var a = document.createElement("a");
    a.className = "btn btn--solid btn--small";
    a.href = START;
    a.textContent = "View plans";
    box.appendChild(h); box.appendChild(p); box.appendChild(a);
    mount.appendChild(box);
  }

  function start() {
    fetch(API, { mode: "cors" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { j ? render(j) : fallback(); })
      .catch(fallback);
  }

  /**
   * The five meeting steps as tabs. The HTML is five plain sections in order,
   * so without this script, or for a search engine, everything is still there.
   */
  function walkthrough(root) {
    var panels = Array.prototype.slice.call(root.querySelectorAll(".walk__step"));
    var bar = document.createElement("div");
    bar.className = "walk__tabs";
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "The five steps of a meeting");

    function show(n, focus) {
      panels.forEach(function (panel, i) {
        var tab = bar.children[i], on = i === n;
        panel.hidden = !on;
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      });
    }

    panels.forEach(function (panel, i) {
      var tab = document.createElement("button");
      tab.type = "button";
      tab.id = "tab-" + panel.id;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panel.id);
      add(tab, "span", "walk__num", String(i + 1));
      add(tab, "span", "", panel.getAttribute("data-label"));
      tab.addEventListener("click", function () { show(i); });
      tab.addEventListener("keydown", function (e) {
        var last = panels.length - 1;
        var to = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        show(to, true);
      });
      bar.appendChild(tab);
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", tab.id);

      if (i < panels.length - 1) {
        var next = add(panel.querySelector(".walk__text"), "button", "walk__next", "Next: " + panels[i + 1].getAttribute("data-label"));
        next.type = "button";
        next.addEventListener("click", function () { show(i + 1, true); });
      }
    });
    root.insertBefore(bar, root.firstChild);
    root.classList.add("walk--tabs");
    show(0);
  }

  function ready() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-walk]"), walkthrough);
    start();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
