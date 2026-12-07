/**
 * Copy feedback: a little kraft gift tag drops in on a string above the copied element,
 * swings like a pendulum and flutters away. No glow, no flashes.
 */
function legacyCopy(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;user-select:text;-webkit-user-select:text";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {}
  ta.remove();
  return ok;
}

let layer: HTMLDivElement | null = null;
let clearTimer = 0;

function getLayer(): HTMLDivElement {
  if (!layer || !layer.isConnected) {
    layer = document.createElement("div");
    layer.id = "copy-fx";
    document.body.appendChild(layer);
  }
  return layer;
}

function fx(label: string, ok: boolean, from?: HTMLElement | null) {
  const root = getLayer();
  root.replaceChildren(); // a new copy replaces the previous effect instead of stacking
  clearTimeout(clearTimer);
  const r = from?.getBoundingClientRect();
  const unit = Math.max(1, Math.min(innerWidth, 2200) / 1500);
  const cx = r ? r.left + r.width / 2 : innerWidth / 2;
  const below = !!r && r.top < 110 * unit;
  const cy = r ? (below ? r.bottom : r.top) : innerHeight - 70 * unit;
  root.style.setProperty("--u", String(unit));

  const tag = document.createElement("div");
  tag.className = "fx-tag" + (below ? " below" : "") + (ok ? "" : " bad");
  tag.style.left = `${cx}px`;
  tag.style.top = `${cy}px`;
  tag.innerHTML = '<span class="fx-string"></span><span class="fx-card"><i class="fx-hole"></i><b></b></span>';
  tag.querySelector("b")!.textContent = label;
  root.appendChild(tag);
  clearTimer = window.setTimeout(() => root.replaceChildren(), 2600);
}

/** Copy text to the clipboard and play the "copied" effect on `from`. */
export async function copyText(text: string, label = "Скопировано", from?: HTMLElement | null) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {}
  if (!ok) ok = legacyCopy(text);
  fx(ok ? label : "Не удалось скопировать", ok, from);
}
