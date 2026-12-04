<!DOCTYPE html>
<html lang="{{ $lang }}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="{{ \App\Support\CssColor::safe($color) }}">
<title>Book a Service</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap');

:root {
  --primary: {{ \App\Support\CssColor::safe($color) }};
  --primary-hover: color-mix(in srgb, var(--primary) 85%, #000);
  --primary-light: color-mix(in srgb, var(--primary) 12%, transparent);
  --bg: #faf8f5;
  --surface: #ffffff;
  --surface-muted: #f6f3ee;
  --border: #e8e4df;
  --text: #1a1a1a;
  --text-secondary: #6b7280;
  --error: #dc2626;
  --error-bg: #fef2f2;
  --success: #16a34a;
  --success-bg: #f0fdf4;
  --radius: 18px;
  --font: 'Inter', system-ui, -apple-system, sans-serif;
  --font-display: 'Cormorant Garamond', Georgia, serif;
  --shadow-sm: 0 1px 2px rgba(0,0,0,.04);
  --shadow: 0 2px 8px rgba(0,0,0,.06);
  --shadow-lg: 0 8px 24px rgba(0,0,0,.08);
}
[data-theme="dark"] {
  --bg: #0d0d0d;
  --surface: #1a1a1a;
  --surface-muted: #202020;
  --border: #2c2c2c;
  --text: #f5f5f5;
  --text-secondary: #9b9ba2;
  --error-bg: rgba(220,38,38,.1);
  --success-bg: rgba(22,163,74,.1);
  --shadow-sm: 0 1px 2px rgba(0,0,0,.2);
  --shadow: 0 2px 8px rgba(0,0,0,.3);
  --shadow-lg: 0 8px 24px rgba(0,0,0,.4);
}

*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--font);background:var(--bg);color:var(--text);line-height:1.5;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
button{cursor:pointer;font-family:inherit}
input,select,textarea{font-family:inherit}
img{max-width:100%;display:block}

/* Layout */
.widget{max-width:980px;margin:0 auto;padding:20px 16px}
.page-layout{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;align-items:start}
.page-layout.full-width{grid-template-columns:minmax(0,1fr)}
@media(max-width:780px){.page-layout{grid-template-columns:1fr}}

/* Header */
.widget-header{display:flex;align-items:center;gap:12px;margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid var(--border)}
.widget-header img{height:36px;width:auto;border-radius:6px}
.widget-header .prop-name{font-size:18px;font-weight:700;letter-spacing:-.02em}

/* Stepper */
.stepper{display:flex;align-items:flex-start;justify-content:center;gap:0;margin-bottom:28px;padding:0 8px}
.stepper-item{display:flex;flex-direction:column;align-items:center;flex:1;position:relative}
.stepper-item:not(:last-child)::after{content:'';position:absolute;top:15px;left:calc(50% + 18px);right:calc(-50% + 18px);height:2px;background:var(--border);transition:background .4s}
.stepper-item:not(:last-child).done::after{background:var(--primary)}
.step-circle{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;border:2px solid var(--border);background:var(--surface);color:var(--text-secondary);transition:all .3s;position:relative;z-index:1}
.stepper-item.active .step-circle,.stepper-item.done .step-circle{border-color:var(--primary);background:var(--primary);color:#fff}
.step-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary);margin-top:6px;text-align:center;white-space:nowrap}
.stepper-item.active .step-label,.stepper-item.done .step-label{color:var(--primary)}

/* Card */
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:24px;margin-bottom:16px;box-shadow:var(--shadow-sm)}
.card-title{font-size:18px;font-weight:700;letter-spacing:-.01em;margin-bottom:4px}
.card-sub{font-size:13px;color:var(--text-secondary);margin-bottom:20px}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:12px 20px;border:none;border-radius:10px;font-size:14px;font-weight:600;transition:all .2s;text-decoration:none}
.btn-primary{background:var(--primary);color:#fff}
.btn-primary:hover{background:var(--primary-hover);transform:translateY(-1px);box-shadow:var(--shadow)}
.btn-outline{background:transparent;color:var(--text);border:1px solid var(--border)}
.btn-outline:hover{border-color:var(--text-secondary);background:var(--primary-light)}
.btn:disabled{opacity:.5;cursor:not-allowed;transform:none!important}
.btn-row{display:flex;gap:12px;margin-top:20px}
.btn-row .btn{flex:1}
/* Per-org button-style override */
[data-button-style="outline"] .btn-primary{background:transparent;color:var(--primary);border:1.5px solid var(--primary)}
[data-button-style="outline"] .btn-primary:hover{background:var(--primary-light)}
[data-button-style="soft"] .btn-primary{background:var(--primary-light);color:var(--primary)}
[data-button-style="soft"] .btn-primary:hover{background:color-mix(in srgb, var(--primary) 22%, transparent)}

/* Form fields */
.field{margin-bottom:16px}
.field label{display:block;font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:6px}
.field input,.field select,.field textarea{width:100%;padding:10px 14px;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text);font-size:14px;outline:none;transition:border-color .2s,box-shadow .2s}
.field input:focus,.field select:focus,.field textarea:focus{border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-light)}
.field textarea{resize:vertical;min-height:72px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media(max-width:600px){.row{grid-template-columns:1fr}}

/* Category tiles */
.cat-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px}
.cat-tile{position:relative;border:2px solid var(--border);border-radius:var(--radius);cursor:pointer;transition:all .25s;background:var(--surface);display:flex;flex-direction:column;overflow:hidden;text-align:center}
.cat-tile:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border));transform:translateY(-2px);box-shadow:var(--shadow-lg)}
.cat-tile.active{border-color:var(--primary);box-shadow:0 0 0 2px var(--primary)}
.cat-thumb{width:100%;height:110px;background:var(--surface-muted);overflow:hidden;position:relative}
.cat-thumb img{width:100%;height:100%;object-fit:cover;transition:transform .4s}
.cat-tile:hover .cat-thumb img{transform:scale(1.05)}
.cat-thumb-fallback{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 18%,transparent),color-mix(in srgb,var(--primary) 4%,transparent))}
.cat-body{padding:14px 12px 16px;display:flex;flex-direction:column;align-items:center;gap:6px;flex:1}
.cat-ico{width:42px;height:42px;border-radius:12px;background:var(--primary-light);color:var(--primary);display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;font-family:var(--font-display);margin-top:-34px;border:3px solid var(--surface);box-shadow:var(--shadow-sm);position:relative;z-index:1}
.cat-tile.no-image .cat-ico{margin-top:0;border:none}
.cat-name{font-size:13px;font-weight:700;color:var(--text)}
.cat-count{font-size:11px;color:var(--text-secondary);font-weight:500}

/* Service cards — image on the RIGHT side (room-widget style, reversed) */
.svc-card{display:flex;flex-direction:row-reverse;gap:0;border:2px solid var(--border);border-radius:var(--radius);overflow:hidden;margin-bottom:16px;transition:all .3s;cursor:pointer;background:var(--surface)}
.svc-card:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border));box-shadow:var(--shadow-lg);transform:translateY(-2px)}
.svc-card.selected{border-color:var(--primary);box-shadow:0 0 0 2px var(--primary)}
.svc-hero{width:260px;min-height:220px;background:var(--surface-muted);flex-shrink:0;overflow:hidden;position:relative}
.svc-hero img{width:100%;height:100%;object-fit:cover;transition:transform .5s}
.svc-card:hover .svc-hero img{transform:scale(1.04)}
.svc-hero-placeholder{width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);font-family:var(--font-display);font-size:40px;opacity:.35;background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 12%,transparent),color-mix(in srgb,var(--primary) 3%,transparent))}
.svc-hero-badge{position:absolute;top:12px;left:12px;padding:5px 10px;background:rgba(255,255,255,.95);backdrop-filter:blur(6px);color:#1a1a1a;border-radius:20px;font-size:10px;font-weight:700;letter-spacing:.3px;text-transform:uppercase;box-shadow:0 2px 6px rgba(0,0,0,.12)}
.svc-body{padding:20px 22px;flex:1;display:flex;flex-direction:column;min-width:0}
.svc-name{font-family:var(--font-display);font-size:1.5rem;font-weight:600;line-height:1.15;color:var(--text)}
.svc-desc{font-size:13px;color:var(--text-secondary);line-height:1.55;margin:8px 0 12px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.svc-meta{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.svc-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;background:var(--surface-muted);border-radius:20px;font-size:11px;font-weight:600;color:var(--text-secondary)}
.svc-tag{padding:4px 10px;background:color-mix(in srgb, var(--primary) 8%, transparent);border-radius:20px;font-size:10px;font-weight:700;color:var(--primary);letter-spacing:.3px;text-transform:uppercase}
.svc-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:auto;padding-top:12px;border-top:1px solid var(--border)}
.svc-pricing{display:flex;flex-direction:column;gap:1px}
.svc-price-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary)}
.svc-price{font-size:20px;font-weight:700;color:var(--primary);line-height:1.1}
.svc-btn{padding:10px 18px;border-radius:10px;font-size:12px;font-weight:700;letter-spacing:.3px;border:2px solid var(--primary);background:transparent;color:var(--primary);transition:all .2s;white-space:nowrap;text-transform:uppercase}
.svc-card.selected .svc-btn,.svc-btn:hover{background:var(--primary);color:#fff}
@media(max-width:600px){.svc-card{flex-direction:column-reverse}.svc-hero{width:100%;min-height:180px}}

/* Master cards — bigger tiles with a strong photo header so the
   provider feels selected as a person, not a thumbnail-and-label pair. */
.master-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:18px}
.master-tile{border:2px solid var(--border);border-radius:var(--radius);overflow:hidden;cursor:pointer;background:var(--surface);transition:all .2s;display:flex;flex-direction:column}
.master-tile:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border));transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,0.08)}
.master-tile.active{border-color:var(--primary);box-shadow:0 6px 20px color-mix(in srgb, var(--primary) 20%, transparent)}
.master-tile.active .master-body{background:var(--primary-light)}
/* Photo header — image-led card with a large square crop. Falls back
   to a tinted initial when no avatar is configured. */
.master-photo{position:relative;width:100%;aspect-ratio:1/1;background:var(--surface-muted);overflow:hidden}
.master-photo img{width:100%;height:100%;object-fit:cover;display:block}
.master-photo-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-size:64px;font-weight:700;color:var(--primary);background:color-mix(in srgb, var(--primary) 10%, var(--surface-muted))}
/* Subtle gradient at the bottom of the photo so the body card visually
   melts into the photo instead of a hard line. */
.master-photo::after{content:'';position:absolute;left:0;right:0;bottom:0;height:40%;background:linear-gradient(to bottom, transparent, rgba(0,0,0,0.18));pointer-events:none}
.master-body{padding:14px 16px;text-align:center;background:var(--surface);transition:background .2s}
.master-name{font-size:15px;font-weight:700;line-height:1.2}
.master-title{font-size:12px;color:var(--text-secondary);margin-top:4px}

/* Calendar */
.cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.cal-head h3{font-family:var(--font-display);font-size:1.2rem}
.cal-nav{display:flex;gap:6px}
.cal-nav button{width:32px;height:32px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);display:flex;align-items:center;justify-content:center;transition:all .2s}
.cal-nav button:hover{border-color:var(--primary);color:var(--primary)}
.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.cal-dow{font-size:10px;font-weight:700;text-transform:uppercase;color:var(--text-secondary);text-align:center;padding:4px}
.cal-day{aspect-ratio:1;border:1px solid var(--border);border-radius:10px;background:var(--surface);font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;color:var(--text);transition:all .15s}
.cal-day.empty{border-color:transparent;background:transparent;cursor:default}
.cal-day.disabled{color:var(--text-secondary);opacity:.35;cursor:not-allowed;background:var(--surface-muted)}
.cal-day.available{cursor:pointer}
.cal-day.available:hover{border-color:var(--primary);color:var(--primary)}
.cal-day.selected{background:var(--primary);color:#fff;border-color:var(--primary)}
.cal-day.today{font-weight:800;border-color:color-mix(in srgb, var(--primary) 40%, var(--border))}

/* Slot grid */
.slot-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:8px;margin-top:16px}
.slot-btn{padding:10px 8px;border:1.5px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font-size:13px;font-weight:600;transition:all .15s}
.slot-btn:hover{border-color:var(--primary);color:var(--primary)}
.slot-btn.selected{background:var(--primary);color:#fff;border-color:var(--primary)}
.slot-btn:disabled{opacity:.4;cursor:not-allowed}
.slot-empty{padding:30px;text-align:center;color:var(--text-secondary);font-size:13px;border:1px dashed var(--border);border-radius:var(--radius)}

/* Extras */
.extra-card{display:flex;align-items:center;gap:14px;padding:14px;border:2px solid var(--border);border-radius:12px;margin-bottom:10px;cursor:pointer;transition:all .2s;background:var(--surface)}
.extra-card:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border))}
.extra-card.checked{border-color:var(--primary);background:var(--primary-light)}
.extra-check{width:22px;height:22px;border-radius:6px;border:2px solid var(--border);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .2s}
.extra-card.checked .extra-check{background:var(--primary);border-color:var(--primary)}
.extra-info{flex:1;min-width:0}
.extra-name{font-size:14px;font-weight:600}
.extra-desc{font-size:12px;color:var(--text-secondary)}
.extra-price{font-size:14px;font-weight:700;color:var(--primary);white-space:nowrap}
.extra-hero{width:64px;height:64px;border-radius:10px;overflow:hidden;background:var(--surface-muted);flex-shrink:0}
.extra-hero img{width:100%;height:100%;object-fit:cover}

/* Summary */
.summary-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow-sm);position:sticky;top:16px;overflow:hidden}
.summary-hero{position:relative;height:150px;background:var(--surface-muted);overflow:hidden}
.summary-hero img{width:100%;height:100%;object-fit:cover}
.summary-hero-placeholder{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 18%,transparent),color-mix(in srgb,var(--primary) 4%,transparent));font-family:var(--font-display);font-size:42px;color:var(--primary);opacity:.55;font-weight:700}
.summary-hero-overlay{position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.55) 0%,transparent 65%)}
.summary-hero-title{position:absolute;bottom:14px;left:18px;right:18px;color:#fff;font-family:var(--font-display);font-size:1.25rem;font-weight:600;line-height:1.2;text-shadow:0 1px 4px rgba(0,0,0,.4)}
.summary-body{padding:20px 22px}
.summary-title{font-family:var(--font-display);font-size:1.15rem;font-weight:600;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border)}
.summary-row{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;font-size:13px;padding:6px 0}
.summary-row .lbl{color:var(--text-secondary)}
.summary-row .val{font-weight:600;text-align:right}
.summary-total{margin-top:14px;padding-top:14px;border-top:1.5px solid var(--border);display:flex;justify-content:space-between;align-items:baseline;font-size:16px;font-weight:700}
.summary-total .val{color:var(--primary);font-size:22px}
.summary-empty{color:var(--text-secondary);font-size:13px;text-align:center;padding:18px 0}

/* Confirmation */
.confirm-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:40px 28px;text-align:center}
.confirm-ico{width:64px;height:64px;border-radius:50%;background:var(--success-bg);color:var(--success);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px}
.confirm-title{font-family:var(--font-display);font-size:2rem;font-weight:600;margin-bottom:8px}
.confirm-sub{color:var(--text-secondary);font-size:14px;max-width:420px;margin:0 auto 24px}
.confirm-ref{display:inline-block;background:var(--surface-muted);padding:10px 20px;border-radius:10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;font-weight:700}

/* Loading / error */
.loading{display:flex;flex-direction:column;align-items:center;padding:60px 20px;color:var(--text-secondary)}
.spinner{width:36px;height:36px;border:3px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin .8s linear infinite;margin-bottom:12px}
@keyframes spin{to{transform:rotate(360deg)}}
.error-box{background:var(--error-bg);color:var(--error);border:1px solid var(--error);border-radius:10px;padding:12px 14px;font-size:13px;margin-bottom:16px}

/* Chip */
.chip{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;background:var(--primary-light);color:var(--primary);border-radius:20px;font-size:11px;font-weight:600}

/* ──────────────────────────────────────────────────────────
   Mobile-first enhancements (phones only — ≤ 640px).
   Purely additive. Desktop/tablet layout above is untouched.
   ────────────────────────────────────────────────────────── */
@media (max-width:640px){
  html,body{overscroll-behavior-y:contain}
  body{padding-bottom:env(safe-area-inset-bottom,0)}

  .widget{padding:12px 12px 32px}
  .widget-header{margin-bottom:16px;padding-bottom:12px;gap:10px}
  .widget-header img{height:28px}
  .widget-header .prop-name{font-size:15px}

  /* Stepper: hide labels, compact circles */
  .stepper{margin-bottom:18px;padding:0 4px}
  .step-label{display:none}
  .step-circle{width:28px;height:28px;font-size:12px}
  .stepper-item:not(:last-child)::after{top:14px;left:calc(50% + 16px);right:calc(-50% + 16px)}

  /* Cards */
  .card{padding:18px 16px;margin-bottom:14px;border-radius:14px}
  .card-title{font-size:17px}
  .card-sub{font-size:12px;margin-bottom:16px}

  /* Inputs: 16px font prevents iOS auto-zoom; larger touch targets */
  .field input,.field select,.field textarea{font-size:16px;padding:13px 14px;min-height:48px}
  .field textarea{min-height:88px}

  /* Buttons: bigger tap area */
  .btn{padding:14px 20px;font-size:15px;min-height:50px;border-radius:12px}

  /* Dock the per-step .btn-row to a fixed footer CTA (Back + Continue) */
  .btn-row{position:fixed;left:0;right:0;bottom:0;margin:0;z-index:60;flex-direction:row;gap:10px;padding:12px 14px calc(12px + env(safe-area-inset-bottom,0));background:var(--surface);border-top:1px solid var(--border);box-shadow:0 -4px 14px rgba(0,0,0,.08)}
  .btn-row .btn{flex:1;margin:0;padding:13px 16px;min-height:52px}
  .btn-row .btn-outline{flex:0 0 38%}
  .btn-row .btn:only-child{flex:1}
  /* Reserve space so docked bar never overlaps the bottom of scrollable content */
  body:has(.btn-row){padding-bottom:calc(92px + env(safe-area-inset-bottom,0))}

  /* Forms: single column */
  .row{grid-template-columns:1fr;gap:12px}

  /* Category tiles: 2 per row on phones */
  .cat-grid{grid-template-columns:repeat(2,1fr);gap:10px}
  .cat-thumb{height:90px}
  .cat-body{padding:12px 10px 14px}
  .cat-ico{width:36px;height:36px;font-size:16px;margin-top:-28px}
  .cat-name{font-size:12px}

  /* Service cards already stack at 600px via existing rule; tighten */
  .svc-hero{min-height:160px}
  .svc-body{padding:16px 18px}
  .svc-name{font-size:1.3rem}
  .svc-desc{font-size:12px;-webkit-line-clamp:3}
  .svc-footer{flex-wrap:wrap;gap:10px}
  .svc-btn{padding:12px 18px;min-height:46px;font-size:12px;flex:1}

  /* Master provider tiles: 2 per row on phones, smaller fallback font */
  .master-grid{grid-template-columns:repeat(2,1fr);gap:12px}
  .master-body{padding:12px 14px}
  .master-photo-fallback{font-size:48px}
  .master-name{font-size:13px}
  .master-title{font-size:10px}

  /* Time-slot grid: 3 per row (more compact, readable) */
  .slot-grid{grid-template-columns:repeat(3,1fr);gap:8px}
  .slot-btn{padding:12px 6px;font-size:13px;min-height:48px}

  /* Extras: taller touch targets */
  .extra-card{padding:14px;gap:12px}
  .extra-hero{width:56px;height:56px}

  /* Summary: reorder to the top of mobile layout, compact + sticky while scrolling */
  .page-layout>div:nth-child(2){order:-1}
  .summary-card{position:sticky;top:0;z-index:40;margin:-12px -12px 14px;border-radius:0 0 16px 16px;box-shadow:0 4px 14px rgba(0,0,0,.08);border-top:none;border-left:none;border-right:none}
  .summary-hero{display:none}
  .summary-body{padding:14px 16px}
  .summary-title{font-size:1rem;margin-bottom:10px;padding-bottom:8px}
  .summary-row{font-size:12px;padding:4px 0}
  .summary-total{margin-top:10px;padding-top:10px;font-size:14px}
  .summary-total .val{font-size:18px}

  /* Calendar: bottom-sheet style + larger day cells */
  .cal-grid{gap:4px}
  .cal-day{min-height:46px;font-size:14px;border-radius:8px}

  /* Confirmation screen tightens */
  .confirm-card{padding:32px 20px}
  .confirm-title{font-size:1.6rem}
  .confirm-sub{font-size:13px}
}
</style>
</head>
<body data-theme="">
<div class="widget">

  <div id="app">
    <div class="loading">
      <div class="spinner"></div>
      <div>Loading booking widget…</div>
    </div>
  </div>

</div>

<script>
(function () {
  'use strict'

  // ─── Config (from Blade) ──────────────────────────────────────────
@php
// A query value goes into a variable first, and the directive in CFG is handed
// the VARIABLE with its flags named. Writing request('category', '') straight
// into the directive looks the same and is not: Blade splits the directive's
// argument at commas, so the '' default landed where the flags go, the flags
// became 512 and Blade's own HEX escaping was lost. A link with
// "<!--<script>" in one of these values then left this whole script unrun.
// The flags are Blade's defaults plus JSON_PARTIAL_OUTPUT_ON_ERROR, which is
// what that accidental 512 was: bytes that are not UTF-8 are written as null,
// not as nothing (a syntax error). Only the spelling of the literal changes,
// never its value. This block starts at the margin and prints nothing, so
// the page's bytes are what they were (ServicesWidgetDepositPageTest compares
// them). tests/Feature/Security/WidgetQueryValueScriptTest.php
$jsQueryFlags   = JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT | JSON_PARTIAL_OUTPUT_ON_ERROR;
$presetCategory = request('category', '');
$presetService  = request('service', '');
$presetMaster   = request('master', '');
$prefillName    = request('prefill_name', '');
$prefillEmail   = request('prefill_email', '');
$prefillPhone   = request('prefill_phone', '');
$sourceTag      = request('source', 'widget');
@endphp
  var CFG = {
    orgToken: @json($orgId),
    apiBase: @json($apiBase),
    lang: @json($lang),
    initialColor: @json($color ? \App\Support\CssColor::safe($color) : ''),
    presetCategory: @json($presetCategory, $jsQueryFlags),
    presetService: @json($presetService, $jsQueryFlags),
    // Template fidelity phase 6.2 — a landing page's "Book with <name>"
    // link lands here with the practitioner already chosen. Numeric id of
    // a master in this org's config; anything else is ignored below.
    presetMaster: @json($presetMaster, $jsQueryFlags),
    // Prefill from query params — used when the widget is loaded inside
    // the member mobile app's WebView, so the guest doesn't have to retype
    // their name/email/phone. All three are optional.
    prefillName:  @json($prefillName, $jsQueryFlags),
    prefillEmail: @json($prefillEmail, $jsQueryFlags),
    prefillPhone: @json($prefillPhone, $jsQueryFlags),
    source:       @json($sourceTag, $jsQueryFlags),
  }

  /* Industry Platform Plan Phase 9.x — per-industry vocabulary for the
     services widget. Both routes that render this view — the standalone
     /services/{token} page and the embeddable /services-widget frame the
     landing pages use (template fidelity phase 6.3) — resolve the org's
     industry and pass BookingWidgetVocab::for($industry) in. Hotel orgs
     see the existing universal copy verbatim (back-compat); beauty /
     medical / restaurant get bespoke labels on the service / provider /
     details steps, the step bar and the summary card. */
  {{-- @json() cannot take an inline array literal: its explode(',') options
       parsing truncates the array at compile time ("Unclosed '[' does not
       match ')'"). Build the default in a PHP variable first, then @json it.
       This default is the view's own last resort for a caller that passes
       no $vocab at all; keep its keys in step with BookingWidgetVocab's
       hotel defaults, which every route now actually sends. --}}
  @php
  $vocabDefault = [
    'svc_service_title'  => 'Select a service',
    'svc_service_sub'    => "Choose the treatment or appointment you'd like to book.",
    'svc_provider_title' => 'Choose your provider',
    'svc_provider_sub'   => 'Pick a specific professional for your appointment.',
    'svc_details_title'  => 'Your details',
    'svc_details_sub'    => "We'll send confirmation to the email you provide.",
    'svc_steps'          => ['Service', 'Provider', 'Date', 'Time', 'Extras', 'Confirm'],
    'svc_provider_label' => 'Provider',
    'svc_any_provider'   => 'Any available',
    'svc_no_providers'   => 'No providers configured for this service yet.',
  ];
  @endphp
  var VOCAB = @json($vocab ?? $vocabDefault);

  // ─── State ────────────────────────────────────────────────────────
  var state = {
    config: null,
    error: null,
    step: 1, // 1=service, 2=master, 3=date, 4=slot, 5=details, 6=payment, 7=confirm
    categoryId: null,
    serviceId: null,
    masterId: null,
    date: null,             // YYYY-MM-DD
    startAt: null,          // ISO
    partySize: 1,
    extras: [],             // [{id, quantity}]
    customer: {
      name:  CFG.prefillName  || '',
      email: CFG.prefillEmail || '',
      phone: CFG.prefillPhone || '',
      notes: '',
    },
    // Source tag — 'mobile_app' when loaded inside the member mobile app's
    // WebView (?source=mobile_app), otherwise the default 'widget'.
    source: CFG.source || 'widget',
    quote: null,
    availability: { date: null, slots: [], loading: false, error: null },
    calendar: { month: null, dates: {}, loading: false },
    submitting: false,
    booking: null,
    idempotencyKey: null,
    paymentIntent: null,
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0
      var v = c === 'x' ? r : (r & 0x3 | 0x8)
      return v.toString(16)
    })
  }
  state.idempotencyKey = uuid()

  // ─── Fetch helpers ─────────────────────────────────────────────────
  function api(path, params) {
    var url = CFG.apiBase + path
    params = params || {}
    params.org = CFG.orgToken
    var qs = Object.keys(params).filter(function (k) { return params[k] != null && params[k] !== '' })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]) })
      .join('&')
    if (qs) url += (url.indexOf('?') > -1 ? '&' : '?') + qs
    return fetch(url, { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.json().then(function (body) { return { ok: r.ok, body: body } }) })
  }

  function post(path, payload, extraHeaders) {
    var headers = Object.assign({ 'Content-Type': 'application/json', 'Accept': 'application/json' }, extraHeaders || {})
    payload = payload || {}
    payload.org = CFG.orgToken
    return fetch(CFG.apiBase + path, { method: 'POST', headers: headers, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().then(function (body) { return { ok: r.ok, body: body } }) })
  }

  // ─── Bootstrap ────────────────────────────────────────────────────
  function loadConfig() {
    api('/v1/services/config').then(function (res) {
      if (!res.ok) {
        state.error = (res.body && res.body.error) || 'Failed to load services configuration.'
        render()
        return
      }
      state.config = res.body

      // Apply admin-configurable style. Mirrors booking-widget's
      // applyStyle() — same setting keys, just `services_widget_*`.
      var s = state.config.style || {}
      var root = document.documentElement
      if (s.theme) document.body.setAttribute('data-theme', s.theme)
      var color = CFG.initialColor || s.primary_color || ''
      if (color) root.style.setProperty('--primary', color)
      if (s.border_radius) root.style.setProperty('--radius', s.border_radius + 'px')
      if (s.font_family) root.style.setProperty('--font', s.font_family)
      if (s.bg_color) root.style.setProperty('--bg', s.bg_color)
      if (s.text_color) root.style.setProperty('--text', s.text_color)
      if (s.button_style) root.setAttribute('data-button-style', s.button_style)
      if (s.custom_css) {
        var prev = document.getElementById('hoteltech-custom-css')
        if (prev) prev.remove()
        var tag = document.createElement('style')
        tag.id = 'hoteltech-custom-css'
        tag.textContent = String(s.custom_css)
        document.head.appendChild(tag)
      }

      // preselect — the deep links a landing page's chips carry (template
      // fidelity phase 6.2): `?service=` from a service row, `?master=`
      // from a practitioner, either or both.
      //
      // Only an id that is actually in this org's config counts. The ids
      // match by construction (the page and the config read the same
      // services/service_masters rows), but a service can be deactivated
      // between the page rendering and the guest clicking, and a guessed
      // id in the URL must not strand the guest on a step with no service
      // behind it — an unknown preset simply falls back to choosing.
      if (CFG.presetCategory) state.categoryId = Number(CFG.presetCategory)
      var presetMaster = CFG.presetMaster && getMaster(Number(CFG.presetMaster)) ? Number(CFG.presetMaster) : null
      var presetService = CFG.presetService && getService(Number(CFG.presetService)) ? getService(Number(CFG.presetService)) : null
      if (presetService) {
        state.serviceId = presetService.id
        var presetPerformers = mastersForService(presetService)
        var presetMasterPerforms = presetMaster !== null && presetPerformers.some(function (m) { return m.id === presetMaster })
        if (presetMasterPerforms) {
          // Both halves named and consistent: straight to the calendar.
          state.masterId = presetMaster
          state.step = 3
        } else {
          // Same rule selectService applies to a manual choice — the
          // provider step only when there is a provider to choose.
          state.masterId = null
          state.step = presetPerformers.length > 0 ? 2 : 3
        }
        if (state.step === 3) loadCalendar()
      } else if (presetMaster !== null) {
        // A practitioner but no service: the guest still picks what to
        // book, and selectService() keeps this choice for them.
        state.masterId = presetMaster
      }

      render()
    }).catch(function (e) {
      state.error = 'Network error: ' + e.message
      render()
    })
  }

  // ─── Helpers ──────────────────────────────────────────────────────
  function getService(id) {
    if (!state.config) return null
    id = id || state.serviceId
    return state.config.services.find(function (s) { return s.id === id }) || null
  }
  function getCategory(id) {
    if (!state.config) return null
    id = id || state.categoryId
    return state.config.categories.find(function (c) { return c.id === id }) || null
  }
  function getMaster(id) {
    if (!state.config) return null
    id = id || state.masterId
    return state.config.masters.find(function (m) { return m.id === id }) || null
  }
  function getExtrasForService() {
    if (!state.config) return []
    var all = state.config.extras || []
    // Filter out extras whose preparation lead time can't be met before
    // the chosen slot. Hotel sets `lead_time_hours` per extra in admin;
    // here we hide anything that needs more notice than the start time
    // allows. Server-side /quote and /confirm refuse the same set.
    if (!state.startAt) return all
    var startTs = new Date(state.startAt).getTime()
    var hoursUntilStart = Math.max(0, Math.floor((startTs - Date.now()) / 3600000))
    return all.filter(function (ex) {
      var lead = parseInt(ex.lead_time_hours || 0, 10) || 0
      return lead === 0 || hoursUntilStart >= lead
    })
  }
  function servicesInCategory(catId) {
    if (!state.config) return []
    return state.config.services.filter(function (s) { return !catId || s.category_id === catId })
  }
  function mastersForService(svc) {
    if (!svc || !state.config) return []
    return state.config.masters.filter(function (m) { return (svc.master_ids || []).indexOf(m.id) > -1 })
  }
  function fmtMoney(amount, ccy) {
    var n = Number(amount) || 0
    return (ccy || state.config.currency || 'EUR') + ' ' + n.toFixed(2)
  }
  function fmtMinutes(m) {
    m = Number(m) || 0
    if (m < 60) return m + ' min'
    var h = Math.floor(m / 60), r = m % 60
    return r ? h + 'h ' + r + 'm' : h + 'h'
  }
  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }
  function resolveImg(path) {
    if (!path) return ''
    if (/^https?:/.test(path)) return path
    var base = CFG.apiBase.replace(/\/api$/, '')
    return base + (path[0] === '/' ? '' : '/') + path
  }
  function ymd(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
  }

  // ─── Actions ──────────────────────────────────────────────────────
  function selectCategory(id) {
    state.categoryId = id
    render()
  }
  function selectService(id) {
    state.serviceId = id
    state.date = null
    state.startAt = null
    state.extras = []
    var svc = getService(id)
    var performers = mastersForService(svc)
    // A practitioner the guest ARRIVED with (?master= from a landing page's
    // "Book with <name>" link) is kept across the service choice as long as
    // they perform the chosen service — that is what the link meant. Any
    // master chosen inside the widget is reset as before, so changing your
    // mind about the service still asks about the provider.
    var keepPreset = CFG.presetMaster && state.masterId === Number(CFG.presetMaster)
      && performers.some(function (m) { return m.id === state.masterId })
    state.masterId = keepPreset ? state.masterId : null
    // If the service has no configured masters, skip the master step
    // entirely — without "Any available" the page would be empty otherwise.
    state.step = keepPreset ? 3 : (performers.length > 0 ? 2 : 3)
    if (state.step === 3) loadCalendar()
    render()
  }
  function selectMaster(id) {
    state.masterId = id
    state.step = 3
    loadCalendar()
    render()
  }
  function goToStep(n) {
    state.step = n
    if (n === 3) loadCalendar()
    render()
  }
  function selectDate(d) {
    state.date = d
    state.startAt = null
    state.step = 4
    loadAvailability()
    render()
  }
  function selectSlot(startIso) {
    state.startAt = startIso
    // Auto-skip the extras step when there's nothing to add — saves the
    // user a redundant tap through an empty page.
    state.step = getExtrasForService().length > 0 ? 5 : 6
    refreshQuote()
    render()
  }
  function toggleExtra(id) {
    var i = state.extras.findIndex(function (x) { return x.id === id })
    if (i > -1) state.extras.splice(i, 1)
    else state.extras.push({ id: id, quantity: 1 })
    refreshQuote()
    render()
  }

  function loadCalendar() {
    var svc = getService()
    if (!svc) return
    var today = new Date()
    var start = today
    var end = new Date(today.getTime() + (state.config.max_advance_days || 60) * 86400000)
    var month = state.calendar.month || (today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0'))
    var firstOfMonth = new Date(month + '-01')
    var lastOfMonth = new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth() + 1, 0)
    start = firstOfMonth < today ? today : firstOfMonth
    end = lastOfMonth

    state.calendar.loading = true
    render()
    api('/v1/services/calendar', {
      service_id: svc.id,
      master_id: state.masterId || undefined,
      start: ymd(start),
      end: ymd(end),
    }).then(function (res) {
      state.calendar.loading = false
      state.calendar.month = month
      if (res.ok) {
        var map = {}
        ;(res.body.available_dates || []).forEach(function (d) { map[d] = true })
        state.calendar.dates = map
      }
      render()
    })
  }

  function navMonth(delta) {
    var m = state.calendar.month || new Date().toISOString().slice(0, 7)
    var parts = m.split('-').map(Number)
    var d = new Date(parts[0], parts[1] - 1 + delta, 1)
    state.calendar.month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    loadCalendar()
    render()
  }

  function loadAvailability() {
    var svc = getService()
    if (!svc || !state.date) return
    state.availability = { date: state.date, slots: [], loading: true, error: null }
    render()
    api('/v1/services/availability', {
      service_id: svc.id,
      master_id: state.masterId || undefined,
      date: state.date,
    }).then(function (res) {
      state.availability.loading = false
      if (!res.ok) {
        state.availability.error = (res.body && res.body.error) || 'Unable to load available times.'
      } else {
        state.availability.slots = res.body.slots || []
      }
      render()
    })
  }

  function refreshQuote() {
    var svc = getService()
    if (!svc || !state.startAt) return
    post('/v1/services/quote', {
      service_id: svc.id,
      service_master_id: state.masterId || undefined,
      start_at: state.startAt,
      party_size: state.partySize,
      extras: state.extras,
    }).then(function (res) {
      if (res.ok) state.quote = res.body
      else state.quote = null
      render()
    })
  }

  function submitBooking() {
    var svc = getService()
    if (!svc || !state.startAt) return
    if (!state.customer.name || !state.customer.email) {
      alert('Please enter your name and email.')
      return
    }
    state.submitting = true
    render()
    post('/v1/services/confirm', {
      service_id: svc.id,
      service_master_id: state.masterId || undefined,
      start_at: state.startAt,
      party_size: state.partySize,
      customer_name: state.customer.name,
      customer_email: state.customer.email,
      customer_phone: state.customer.phone,
      customer_notes: state.customer.notes,
      extras: state.extras,
      payment_intent_id: state.paymentIntent ? state.paymentIntent.id : null,
      quote_token: state.paymentIntent ? state.paymentIntent.quote_token : null,
      source: state.source,
    }, { 'Idempotency-Key': state.idempotencyKey }).then(function (res) {
      state.submitting = false
      if (!res.ok) {
        alert((res.body && res.body.error) || 'Booking failed. Please try again.')
      } else {
        state.booking = res.body
        state.step = 7
      }
      render()
    })
  }

  // ─── Render ───────────────────────────────────────────────────────
  function render() {
    var app = document.getElementById('app')
    if (!app) return
    if (state.error) { app.innerHTML = renderError(state.error); postHeight(); return }
    if (!state.config) { app.innerHTML = renderLoading(); postHeight(); return }

    var html = renderHeader()
    html += renderStepper()
    // Steps 1 and 7 don't render the right-hand booking summary, so the
    // service-list / confirmation page should fill the full width
    // instead of leaving a 340pt empty column.
    var noSummary = state.step === 1 || state.step === 7
    html += '<div class="page-layout' + (noSummary ? ' full-width' : '') + '">'
    html += '<div>'
    switch (state.step) {
      case 1: html += renderStep1Service(); break
      case 2: html += renderStep2Master(); break
      case 3: html += renderStep3Date(); break
      case 4: html += renderStep4Slot(); break
      case 5: html += renderStep5Extras(); break
      case 6: html += renderStep6Confirm(); break
      case 7: html += renderStep7Confirm(); break
@if ($deposit ?? false)
      case 8: html += renderDepositStep(); break
@endif
    }
    html += '</div>'
    if (state.step !== 7 && state.step !== 1) html += '<div>' + renderSummary() + '</div>'
    html += '</div>'

    app.innerHTML = html
    bindEvents()
@if ($deposit ?? false)
    if (state.step === 8) mountDeposit()
@endif
    postHeight()
  }

  function postHeight() {
    try {
      var h = document.documentElement.scrollHeight
      parent.postMessage({ type: 'hoteltech-services-height', height: h }, '*')
    } catch (e) {}
  }

  function renderHeader() {
    var style = state.config.style || {}
    if (!style.show_name && !style.show_logo) return ''
    var h = '<div class="widget-header">'
    if (style.show_logo && style.logo_url) {
      h += '<img src="' + escapeHtml(resolveImg(style.logo_url)) + '" alt="">'
    }
    if (style.show_name && style.property_name) {
      h += '<div class="prop-name">' + escapeHtml(style.property_name) + '</div>'
    }
    h += '</div>'
    return h
  }

  function renderStepper() {
    // Step model: 1=Service · 2=Provider · 3=Date · 4=Time · 5=Extras · 6=Confirm
    // Step 7 is the post-submit "Booking confirmed" page — it visually
    // collapses to step 6 (Confirm) on the stepper.
    //
    // The labels are the industry's (VOCAB.svc_steps — "Treatment /
    // Therapist" for beauty, "Booking / Section" for a restaurant): this
    // bar used to hardcode 'Master', the data model's noun, and a guest
    // arriving from a page that said "Therapists" read it here.
    var steps = VOCAB.svc_steps
    var current = state.step === 7 ? 6 : state.step
@if ($deposit ?? false)
    if (state.step === 8) current = 6
@endif
    var h = '<div class="stepper">'
    steps.forEach(function (label, i) {
      var idx = i + 1
      var cls = 'stepper-item'
      if (current === idx) cls += ' active'
      else if (current > idx) cls += ' done'
      h += '<div class="' + cls + '">'
      h += '<div class="step-circle">' + (current > idx ? '✓' : idx) + '</div>'
      h += '<div class="step-label">' + escapeHtml(label) + '</div>'
      h += '</div>'
    })
    h += '</div>'
    return h
  }

  // Step 1: choose category/service
  function renderStep1Service() {
    var cats = state.config.categories || []
    var h = ''
    if (cats.length > 0) {
      h += '<div class="card"><h2 class="card-title">Choose a category</h2><p class="card-sub">Pick what you\'re interested in to see available services.</p>'
      h += '<div class="cat-grid">'
      // "All services" tile intentionally omitted — staff requested a
      // category-only entry point. Users pick a category, then a service
      // from that category. If no categoryId is preset, the service list
      // below still falls through to "all" until a category is chosen.
      cats.forEach(function (c) {
        var count = state.config.services.filter(function (s) { return s.category_id === c.id }).length
        var ico = c.icon ? escapeHtml(c.icon.slice(0, 2)) : (c.name || '?').charAt(0)
        var hasImg = !!c.image
        h += '<div class="cat-tile' + (hasImg ? '' : ' no-image') + (state.categoryId === c.id ? ' active' : '') + '" data-act="cat" data-id="' + c.id + '">'
        if (hasImg) {
          h += '<div class="cat-thumb"><img src="' + escapeHtml(resolveImg(c.image)) + '" alt="' + escapeHtml(c.name) + '" loading="lazy" decoding="async"></div>'
        }
        h += '<div class="cat-body">'
        h += '<div class="cat-ico" style="' + (c.color ? 'background:color-mix(in srgb,' + c.color + ' 14%,transparent);color:' + c.color : '') + '">' + escapeHtml(ico) + '</div>'
        h += '<div class="cat-name">' + escapeHtml(c.name) + '</div>'
        h += '<div class="cat-count">' + count + ' service' + (count === 1 ? '' : 's') + '</div>'
        h += '</div></div>'
      })
      h += '</div></div>'
    }

    var list = servicesInCategory(state.categoryId)
    /* Phase 9.x — services step title + sub flex per industry. */
    h += '<div class="card"><h2 class="card-title">' + escapeHtml(VOCAB.svc_service_title) + '</h2><p class="card-sub">' + escapeHtml(VOCAB.svc_service_sub) + '</p>'
    if (list.length === 0) {
      h += '<div class="slot-empty">No services available in this category yet.</div>'
    } else {
      list.forEach(function (s) {
        var tagsHtml = ''
        ;(s.tags || []).slice(0, 2).forEach(function (t) { tagsHtml += '<span class="svc-tag">' + escapeHtml(t) + '</span>' })
        var durationChip = '<span class="svc-chip">⏱ ' + fmtMinutes(s.duration_minutes) + '</span>'
        var cat = getCategory(s.category_id)
        var catChip = cat ? '<span class="svc-chip" style="' + (cat.color ? 'color:' + cat.color + ';background:color-mix(in srgb,' + cat.color + ' 10%,transparent)' : '') + '">' + escapeHtml(cat.name) + '</span>' : ''
        h += '<div class="svc-card' + (state.serviceId === s.id ? ' selected' : '') + '" data-act="svc" data-id="' + s.id + '">'
        h += '<div class="svc-hero">'
        if (s.image) h += '<img src="' + escapeHtml(resolveImg(s.image)) + '" alt="' + escapeHtml(s.name || '') + '" loading="lazy" decoding="async">'
        else h += '<div class="svc-hero-placeholder">' + escapeHtml((s.name || '?').charAt(0)) + '</div>'
        if ((s.tags || []).indexOf('featured') >= 0) h += '<div class="svc-hero-badge">Featured</div>'
        h += '</div>'
        h += '<div class="svc-body">'
        h += '<div class="svc-name">' + escapeHtml(s.name) + '</div>'
        if (s.short_description || s.description) {
          h += '<div class="svc-desc">' + escapeHtml(s.short_description || s.description) + '</div>'
        }
        h += '<div class="svc-meta">' + durationChip + catChip + tagsHtml + '</div>'
        h += '<div class="svc-footer">'
        h += '<div class="svc-pricing"><div class="svc-price-label">From</div><div class="svc-price">' + fmtMoney(s.price, s.currency) + '</div></div>'
        h += '<button class="svc-btn">Select →</button></div>'
        h += '</div></div>'
      })
    }
    h += '</div>'
    return h
  }

  // Step 2: choose master
  function renderStep2Master() {
    var svc = getService()
    if (!svc) return ''
    var masters = mastersForService(svc)
    var h = '<div class="card">'
    /* Phase 9.x — provider step title + sub flex per industry
       ("stylist or therapist" for beauty, "practitioner" for medical,
       "section" for restaurant). */
    h += '<h2 class="card-title">' + escapeHtml(VOCAB.svc_provider_title) + '</h2><p class="card-sub">' + escapeHtml(VOCAB.svc_provider_sub) + '</p>'
    // Edge case: service somehow has no configured masters. selectService
    // already skips this step in that case, but if the user lands here
    // via Back navigation we surface a helpful message instead of a void.
    if (masters.length === 0) {
      h += '<p class="slot-empty">' + escapeHtml(VOCAB.svc_no_providers) + '</p>'
      h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="1">Back</button></div>'
      h += '</div>'
      return h
    }
    h += '<div class="master-grid">'
    // "Any available" tile intentionally omitted — staff requested an
    // explicit-master flow so the calendar reflects each master's real
    // availability, not the first-free pool.
    masters.forEach(function (m) {
      var initial = (m.name || '?').charAt(0).toUpperCase()
      h += '<div class="master-tile' + (state.masterId === m.id ? ' active' : '') + '" data-act="mst" data-id="' + m.id + '">'
      // Photo header — 1:1 image (or initial fallback). The photo card is
      // the dominant element of each tile per the latest design pass.
      h += '<div class="master-photo">'
      if (m.avatar) {
        h += '<img src="' + escapeHtml(resolveImg(m.avatar)) + '" alt="' + escapeHtml(m.name || '') + '" loading="lazy" decoding="async">'
      } else {
        h += '<div class="master-photo-fallback">' + escapeHtml(initial) + '</div>'
      }
      h += '</div>'
      h += '<div class="master-body">'
      h += '<div class="master-name">' + escapeHtml(m.name) + '</div>'
      if (m.title) h += '<div class="master-title">' + escapeHtml(m.title) + '</div>'
      h += '</div>'
      h += '</div>'
    })
    h += '</div>'
    h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="1">Back</button>'
    h += '<button class="btn btn-primary" data-act="next" data-to="3">Continue</button></div>'
    h += '</div>'
    return h
  }

  // Step 3: date picker
  function renderStep3Date() {
    var month = state.calendar.month || new Date().toISOString().slice(0, 7)
    var parts = month.split('-').map(Number)
    var first = new Date(parts[0], parts[1] - 1, 1)
    var last = new Date(parts[0], parts[1], 0)
    var startDow = first.getDay() === 0 ? 6 : first.getDay() - 1
    var monthLabel = first.toLocaleString(CFG.lang || 'en', { month: 'long', year: 'numeric' })
    var today = ymd(new Date())

    var h = '<div class="card">'
    h += '<h2 class="card-title">Pick a date</h2><p class="card-sub">Greyed-out days are unavailable or outside our booking window.</p>'
    h += '<div class="cal-head"><h3>' + escapeHtml(monthLabel) + '</h3>'
    h += '<div class="cal-nav"><button data-act="cal-prev">‹</button><button data-act="cal-next">›</button></div></div>'

    h += '<div class="cal-grid">'
    ;['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].forEach(function (d) {
      h += '<div class="cal-dow">' + d + '</div>'
    })
    for (var i = 0; i < startDow; i++) h += '<div class="cal-day empty"></div>'
    for (var day = 1; day <= last.getDate(); day++) {
      var d = parts[0] + '-' + String(parts[1]).padStart(2, '0') + '-' + String(day).padStart(2, '0')
      var isPast = d < today
      var isAvail = !!state.calendar.dates[d]
      var cls = 'cal-day'
      if (isPast || !isAvail) cls += ' disabled'
      else cls += ' available'
      if (d === state.date) cls += ' selected'
      if (d === today) cls += ' today'
      var dataAttr = (isPast || !isAvail) ? '' : 'data-act="date" data-id="' + d + '"'
      h += '<div class="' + cls + '" ' + dataAttr + '>' + day + '</div>'
    }
    h += '</div>'

    if (state.calendar.loading) h += '<div class="loading" style="padding:14px;"><div class="spinner"></div></div>'

    h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="2">Back</button></div>'
    h += '</div>'
    return h
  }

  // Step 4: slot picker
  function renderStep4Slot() {
    var dateLabel = ''
    try { dateLabel = new Date(state.date).toLocaleDateString(CFG.lang || 'en', { weekday:'long', month:'long', day:'numeric' }) } catch (e) {}

    var h = '<div class="card">'
    h += '<h2 class="card-title">Pick a time</h2><p class="card-sub">Available start times for ' + escapeHtml(dateLabel) + '.</p>'
    if (state.availability.loading) {
      h += '<div class="loading"><div class="spinner"></div><div>Checking availability…</div></div>'
    } else if (state.availability.error) {
      h += '<div class="error-box">' + escapeHtml(state.availability.error) + '</div>'
    } else if ((state.availability.slots || []).length === 0) {
      h += '<div class="slot-empty">No available times on this day. Try another date.</div>'
    } else {
      h += '<div class="slot-grid">'
      state.availability.slots.forEach(function (s) {
        var sel = s.start === state.startAt ? ' selected' : ''
        h += '<button class="slot-btn' + sel + '" data-act="slot" data-id="' + escapeHtml(s.start) + '">' + escapeHtml(s.time_label) + '</button>'
      })
      h += '</div>'
    }
    h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="3">Back</button></div>'
    h += '</div>'
    return h
  }

  // Step 5: extras only — optional upgrades and add-ons.
  function renderStep5Extras() {
    var extras = getExtrasForService()
    var h = '<div class="card">'
    h += '<h2 class="card-title">Add extras</h2>'
    if (extras.length > 0) {
      h += '<p class="card-sub">Optional upgrades and add-ons. Skip if you don\'t need any.</p>'
      extras.forEach(function (x) {
        var checked = state.extras.some(function (e) { return e.id === x.id })
        var priceNote = x.price_type === 'per_person' ? ' / person' : ''
        h += '<div class="extra-card' + (checked ? ' checked' : '') + '" data-act="extra" data-id="' + x.id + '">'
        if (x.image) h += '<div class="extra-hero"><img src="' + escapeHtml(resolveImg(x.image)) + '" alt="' + escapeHtml(x.name || '') + '" loading="lazy" decoding="async"></div>'
        h += '<div class="extra-check">' + (checked ? '✓' : '') + '</div>'
        h += '<div class="extra-info"><div class="extra-name">' + escapeHtml(x.name) + '</div>'
        if (x.description) h += '<div class="extra-desc">' + escapeHtml(x.description) + '</div>'
        h += '</div>'
        h += '<div class="extra-price">' + fmtMoney(x.price, x.currency) + '<span style="font-weight:500;color:var(--text-secondary);font-size:11px">' + priceNote + '</span></div>'
        h += '</div>'
      })
    } else {
      h += '<p class="card-sub">No extras available for this service.</p>'
    }
    h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="4">Back</button>'
    h += '<button class="btn btn-primary" data-act="next" data-to="6">Continue</button></div>'
    h += '</div>'
    return h
  }

  // Step 6: contact details + final confirm. Combines what used to be the
  // standalone "Details" step and the inline submit button — staff wanted
  // the contact form to live alongside the final booking summary so the
  // last screen before confirming is one tidy page.
  function renderStep6Confirm() {
    var h = '<div class="card">'
    /* Phase 9.x — "Your details" → "Client / Patient / Diner details"
       per industry. Sub stays universal. */
    h += '<h2 class="card-title">' + escapeHtml(VOCAB.svc_details_title) + '</h2><p class="card-sub">' + escapeHtml(VOCAB.svc_details_sub) + '</p>'
    h += '<div class="row">'
    h += '<div class="field"><label>Full name *</label><input data-act="customer" data-field="name" value="' + escapeHtml(state.customer.name) + '" placeholder="Jane Doe" autocomplete="name" autocapitalize="words" spellcheck="false"></div>'
    h += '<div class="field"><label>Email *</label><input type="email" data-act="customer" data-field="email" value="' + escapeHtml(state.customer.email) + '" placeholder="jane@example.com" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false"></div>'
    h += '</div>'
    // Party size field intentionally removed — staff requested only Full
    // Name / Email / Phone / Notes. state.partySize stays 1 by default
    // so the backend quote/confirm payloads keep their existing shape.
    h += '<div class="field"><label>Phone</label><input type="tel" data-act="customer" data-field="phone" value="' + escapeHtml(state.customer.phone) + '" placeholder="+1 ..." autocomplete="tel" inputmode="tel"></div>'
    h += '<div class="field"><label>Notes (optional)</label><textarea data-act="customer" data-field="notes" placeholder="Anything we should know?">' + escapeHtml(state.customer.notes) + '</textarea></div>'
    // Back skips step 5 when the service has no extras — users would
    // otherwise land on an empty extras page they'd just have to skip
    // forward through again.
    var backTarget = getExtrasForService().length > 0 ? 5 : 4
    h += '<div class="btn-row"><button class="btn btn-outline" data-act="back" data-to="' + backTarget + '">Back</button>'
    h += '<button class="btn btn-primary" data-act="submit"' + (state.submitting ? ' disabled' : '') + '>'
@if ($deposit ?? false)
    h += (state.submitting ? 'Booking…' : (depositDue() ? 'Continue to deposit' : 'Confirm booking')) + '</button></div>'
@else
    h += (state.submitting ? 'Booking…' : 'Confirm booking') + '</button></div>'
@endif
    if (state.config.cancellation_policy) {
      h += '<p style="font-size:11px;color:var(--text-secondary);margin-top:12px;text-align:center">' + escapeHtml(state.config.cancellation_policy) + '</p>'
    }
    h += '</div>'
    return h
  }

  // Step 7: confirmation
  function renderStep7Confirm() {
    var b = state.booking
    if (!b) return ''
    var ref = b.booking_reference || (b.booking && b.booking.booking_reference)
    var booking = b.booking || {}
    var startLabel = ''
    try { startLabel = new Date(booking.start_at).toLocaleString(CFG.lang || 'en', { weekday:'long', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' }) } catch(e) {}
    var h = '<div class="confirm-card">'
    h += '<div class="confirm-ico">'
    h += '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
    h += '</div>'
    h += '<div class="confirm-title">Booking confirmed</div>'
    h += '<div class="confirm-sub">Thanks ' + escapeHtml(booking.customer_name || '') + '! We\'ve booked your appointment and sent a confirmation to ' + escapeHtml(booking.customer_email || '') + '.</div>'
    if (startLabel) h += '<div style="margin-bottom:14px;font-size:15px"><strong>' + escapeHtml(startLabel) + '</strong></div>'
    if (ref) h += '<div class="confirm-ref">' + escapeHtml(ref) + '</div>'
@if ($deposit ?? false)
    if (b.deposit) h += '<div class="confirm-sub">Deposit paid: ' + escapeHtml(fmtMoney(b.deposit.amount, b.deposit.currency)) + '.' + (b.deposit.refund_until ? ' Cancel by ' + escapeHtml(b.deposit.refund_until) + ' for a full refund of your deposit.' : '') + '</div>'
@endif
    h += '<div style="margin-top:28px"><button class="btn btn-outline" style="width:auto;padding:10px 22px" data-act="again">Book another service</button></div>'
    h += '</div>'
    return h
  }

  function renderSummary() {
    var svc = getService()
    var master = getMaster()
    var h = '<div class="summary-card">'
    if (!svc) {
      h += '<div class="summary-body"><div class="summary-title">Your booking</div>'
      h += '<div class="summary-empty">Select a service to get started.</div></div></div>'
      return h
    }

    // Hero image from selected service (falls back to category thumb or placeholder)
    var cat = getCategory(svc.category_id)
    var heroSrc = svc.image || (cat && cat.image) || ''
    h += '<div class="summary-hero">'
    if (heroSrc) h += '<img src="' + escapeHtml(resolveImg(heroSrc)) + '" alt="">'
    else h += '<div class="summary-hero-placeholder">' + escapeHtml((svc.name || '?').charAt(0)) + '</div>'
    h += '<div class="summary-hero-overlay"></div>'
    h += '<div class="summary-hero-title">' + escapeHtml(svc.name) + '</div>'
    h += '</div>'

    h += '<div class="summary-body">'
    h += '<div class="summary-title">Booking summary</div>'
    h += '<div class="summary-row"><span class="lbl">Duration</span><span class="val">' + fmtMinutes(svc.duration_minutes) + '</span></div>'
    if (master) h += '<div class="summary-row"><span class="lbl">' + escapeHtml(VOCAB.svc_provider_label) + '</span><span class="val">' + escapeHtml(master.name) + '</span></div>'
    else if (state.step >= 3) h += '<div class="summary-row"><span class="lbl">' + escapeHtml(VOCAB.svc_provider_label) + '</span><span class="val">' + escapeHtml(VOCAB.svc_any_provider) + '</span></div>'
    if (state.date) {
      var dateLabel = ''
      try { dateLabel = new Date(state.date).toLocaleDateString(CFG.lang || 'en', { month:'short', day:'numeric', year:'numeric' }) } catch(e) { dateLabel = state.date }
      h += '<div class="summary-row"><span class="lbl">Date</span><span class="val">' + escapeHtml(dateLabel) + '</span></div>'
    }
    if (state.startAt) {
      var t = ''
      try { t = new Date(state.startAt).toLocaleTimeString(CFG.lang || 'en', { hour:'2-digit', minute:'2-digit' }) } catch(e) {}
      h += '<div class="summary-row"><span class="lbl">Time</span><span class="val">' + escapeHtml(t) + '</span></div>'
    }
    // Party-size summary row removed alongside the form field.

    var q = state.quote
    if (q) {
      h += '<div class="summary-row"><span class="lbl">Service</span><span class="val">' + fmtMoney(q.service_price, q.currency) + '</span></div>'
      ;(q.extras || []).forEach(function (e) {
        h += '<div class="summary-row"><span class="lbl">' + escapeHtml(e.name) + ' ×' + e.quantity + '</span><span class="val">' + fmtMoney(e.line_total, q.currency) + '</span></div>'
      })
      h += '<div class="summary-total"><span>Total</span><span class="val">' + fmtMoney(q.total_amount, q.currency) + '</span></div>'
@if ($deposit ?? false)
      if (q.deposit) h += '<div class="summary-row"><span class="lbl">Deposit now</span><span class="val">' + fmtMoney(q.deposit.amount, q.currency) + '</span></div>'
@endif
    } else if (!state.startAt) {
      h += '<div class="summary-total"><span>From</span><span class="val">' + fmtMoney(svc.price, svc.currency) + '</span></div>'
    }
    h += '</div></div>'
    return h
  }

  function renderLoading() {
    return '<div class="loading"><div class="spinner"></div><div>Loading…</div></div>'
  }
  function renderError(msg) {
    return '<div class="card"><div class="error-box">' + escapeHtml(msg) + '</div></div>'
  }

  // ─── Event binding ────────────────────────────────────────────────
  function bindEvents() {
    var app = document.getElementById('app')
    app.querySelectorAll('[data-act]').forEach(function (el) {
      var act = el.getAttribute('data-act')
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.addEventListener('input', function (e) { handle(act, el, e) })
      } else {
        el.addEventListener('click', function (e) { handle(act, el, e) })
      }
    })
  }

  function handle(act, el, e) {
@if ($deposit ?? false)
    if (handleDeposit(act)) return
@endif
    if (act === 'cat') { selectCategory(el.getAttribute('data-id') ? Number(el.getAttribute('data-id')) : null); return }
    if (act === 'svc') { selectService(Number(el.getAttribute('data-id'))); return }
    if (act === 'mst') { state.masterId = el.getAttribute('data-id') ? Number(el.getAttribute('data-id')) : null; render(); return }
    if (act === 'back') { goToStep(Number(el.getAttribute('data-to'))); return }
    if (act === 'next') { goToStep(Number(el.getAttribute('data-to'))); return }
    if (act === 'date') { selectDate(el.getAttribute('data-id')); return }
    if (act === 'slot') { selectSlot(el.getAttribute('data-id')); return }
    if (act === 'cal-prev') { navMonth(-1); return }
    if (act === 'cal-next') { navMonth(1); return }
    if (act === 'extra') { toggleExtra(Number(el.getAttribute('data-id'))); return }
    if (act === 'customer') { state.customer[el.getAttribute('data-field')] = el.value; return }
    if (act === 'party') { state.partySize = Math.max(1, Number(el.value) || 1); refreshQuote(); return }
    if (act === 'submit') { submitBooking(); return }
    if (act === 'again') {
      state = Object.assign({}, state, {
        step: 1, categoryId: null, serviceId: null, masterId: null,
        date: null, startAt: null, extras: [], quote: null, booking: null,
        customer: { name: '', email: '', phone: '', notes: '' },
        idempotencyKey: uuid(),
        availability: { date: null, slots: [], loading: false, error: null },
        calendar: { month: null, dates: {}, loading: false },
      })
      render()
      return
    }
  }

@if ($deposit ?? false)
  // ─── Deposit (Part H) ─────────────────────────────────────────────
  // In the page only for a venue that switched deposits on. The server
  // works the amount out (quote.deposit); this step asks for the deposit's
  // payment intent, shows Stripe's own card fields (the Payment Element)
  // and books once the card is authorised. confirm() charges the deposit
  // right after saving the booking, or releases it when the time was taken.
  function emptyDeposit() {
    return { stripe: null, elements: null, element: null, intent: null, loading: false, paying: false, error: null }
  }
  var dep = emptyDeposit()

  // One Stripe.js instance for the page (Stripe asks for one); each visit to the step reuses it.
  var stripeInstance = null
  function stripeJs() {
    if (!stripeInstance) stripeInstance = window.Stripe(state.config.stripe_publishable_key)
    return stripeInstance
  }

  function depositDue() {
    return !!(state.quote && state.quote.deposit && state.config && state.config.stripe_publishable_key)
  }

  function loadStripe() {
    if (window.Stripe) return Promise.resolve(window.Stripe)
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script')
      s.src = 'https://js.stripe.com/v3/'
      s.onload = function () { window.Stripe ? resolve(window.Stripe) : reject(new Error('stripe')) }
      s.onerror = function () { reject(new Error('stripe')) }
      document.head.appendChild(s)
    })
  }

  // The client's details go with the intent too: a mistyped email is answered before a card is held.
  function depositBody() {
    var svc = getService()
    return {
      service_id: svc.id,
      service_master_id: state.masterId || undefined,
      start_at: state.startAt,
      party_size: state.partySize,
      extras: state.extras,
      customer_name: state.customer.name,
      customer_email: state.customer.email,
      customer_phone: state.customer.phone,
      customer_notes: state.customer.notes,
    }
  }

  // What the server says went wrong: its own sentence, or the first field it refused.
  function depositProblem(body, fallback) {
    return (body && (body.error || body.message)) || fallback
  }

  // Every visit to this step asks for a new intent: the time or the extras
  // may have changed since the last one, and confirm() refuses an intent
  // made for another time or amount.
  function startDeposit() {
    if (!state.customer.name || !state.customer.email) {
      alert('Please enter your name and email.')
      return
    }
    dep = emptyDeposit()
    dep.loading = true
    state.step = 8
    render()
    Promise.all([loadStripe(), post('/v1/services/payment-intent', depositBody())]).then(function (r) {
      var res = r[1]
      dep.loading = false
      if (!res.ok || !res.body || !res.body.client_secret || !res.body.deposit) {
        dep.error = depositProblem(res.body, 'The deposit could not be prepared. Please try again.')
        render()
        return
      }
      dep.intent = res.body
      dep.stripe = stripeJs()
      dep.elements = dep.stripe.elements({ clientSecret: res.body.client_secret })
      dep.element = dep.elements.create('payment')
      render()
    }, function () {
      dep.loading = false
      dep.error = 'The card form could not be loaded. Check your connection and try again.'
      render()
    })
  }

  // render() rebuilds the page: Stripe's card fields go back into the new box.
  function mountDeposit() {
    var box = document.getElementById('deposit-card')
    if (!box || !dep.element) return
    try { dep.element.unmount() } catch (e) {}
    dep.element.mount(box)
  }

  // The button and the message change in place: a render() here would rebuild the page under Stripe's card fields
  // (remounting them) just as confirmPayment() reads them.
  function paintDeposit() {
    var pay = document.querySelector('[data-act="pay"]')
    var back = document.querySelector('[data-act="deposit-back"]')
    var err = document.getElementById('deposit-error')
    if (pay) { pay.disabled = dep.paying; pay.textContent = dep.paying ? 'Paying…' : payLabel() }
    if (back) back.disabled = dep.paying
    if (err) { err.textContent = dep.error || ''; err.hidden = !dep.error }
  }

  function payDeposit() {
    if (!dep.stripe || !dep.elements || dep.paying) return
    dep.paying = true
    dep.error = null
    paintDeposit()
    dep.stripe.confirmPayment({
      elements: dep.elements,
      redirect: 'if_required',
      confirmParams: {
        return_url: location.href,
        payment_method_data: { billing_details: { name: state.customer.name, email: state.customer.email } },
      },
    }).then(function (result) {
      if (result.error) {
        dep.paying = false
        dep.error = result.error.message || 'Your card was not accepted.'
        paintDeposit()
        return
      }
      bookWithDeposit(dep.intent.payment_intent_id)
    }, function () {
      dep.paying = false
      dep.error = 'The card could not be checked. Please try again.'
      paintDeposit()
    })
  }

  function bookWithDeposit(intentId) {
    var body = depositBody()
    body.customer_name = state.customer.name
    body.customer_email = state.customer.email
    body.customer_phone = state.customer.phone
    body.customer_notes = state.customer.notes
    body.payment_intent_id = intentId
    body.quote_token = dep.intent ? dep.intent.quote_token : null
    body.source = state.source
    post('/v1/services/confirm', body, { 'Idempotency-Key': state.idempotencyKey }).then(function (res) {
      dep.paying = false
      if (res.ok) {
        state.booking = res.body
        state.step = 7
        render()
        return
      }
      var message = depositProblem(res.body, 'Booking failed. Please try again.')
      if (res.body && res.body.code === 'slot_taken') {
        // The server released the deposit: nothing was charged. Choose another time.
        alert(message)
        dep = emptyDeposit()
        state.idempotencyKey = uuid()
        selectDate(state.date)
        return
      }
      // Any other refusal may have spent the intent: the step starts again.
      dep = emptyDeposit()
      dep.error = message
      render()
    }, function () {
      dep.paying = false
      dep.error = 'No answer from the server. If you are not booked, the hold on your card is released within the hour.'
      render()
    })
  }

  // The amount on the button is the one the intent holds (a quote can be older).
  function payLabel() {
    var q = state.quote || {}
    var d = (dep.intent && dep.intent.deposit) || q.deposit || {}
    return 'Pay ' + fmtMoney(d.amount, q.currency) + ' and book'
  }

  function renderDepositStep() {
    var q = state.quote || {}
    var d = (dep.intent && dep.intent.deposit) || q.deposit || {}
    var h = '<div class="card">'
    h += '<h2 class="card-title">Deposit</h2>'
    if (Number(d.amount) >= Number(q.total_amount)) {
      h += '<p class="card-sub">Pay <strong>' + escapeHtml(fmtMoney(d.amount, q.currency)) + '</strong> now to book.</p>'
    } else {
      h += '<p class="card-sub">Pay a deposit of <strong>' + escapeHtml(fmtMoney(d.amount, q.currency)) + '</strong> now (' + escapeHtml(String(d.percent)) + '% of ' + escapeHtml(fmtMoney(q.total_amount, q.currency)) + '). You pay the rest at the venue.</p>'
    }
    h += '<p class="card-sub">' + (Number(d.cancel_hours) > 0
      ? 'Cancel at least ' + escapeHtml(String(d.cancel_hours)) + ' hours before for a full refund of your deposit; after that, or if you don\'t come, the venue keeps it.'
      : 'Cancel before your visit for a full refund of your deposit; if you don\'t come, the venue keeps it.') + '</p>'
    if (dep.loading) h += '<div class="loading"><div class="spinner"></div><div>Preparing the card form…</div></div>'
    h += '<div id="deposit-card" class="field"></div>'
    h += '<div id="deposit-error" class="error-box" role="alert"' + (dep.error ? '' : ' hidden') + '>' + escapeHtml(dep.error || '') + '</div>'
    h += '<div class="btn-row"><button class="btn btn-outline" data-act="deposit-back"' + (dep.paying ? ' disabled' : '') + '>Back</button>'
    if (dep.element) {
      h += '<button class="btn btn-primary" data-act="pay"' + (dep.paying ? ' disabled' : '') + '>' + escapeHtml(dep.paying ? 'Paying…' : payLabel()) + '</button>'
    } else if (!dep.loading) {
      h += '<button class="btn btn-primary" data-act="deposit-retry">Try again</button>'
    }
    h += '</div></div>'
    return h
  }

  function handleDeposit(act) {
    if (act === 'submit' && depositDue()) { startDeposit(); return true }
    if (act === 'pay') { payDeposit(); return true }
    if (act === 'deposit-retry') { startDeposit(); return true }
    if (act === 'deposit-back') { dep = emptyDeposit(); state.step = 6; render(); return true }
    if (act === 'again') dep = emptyDeposit()
    return false
  }
@endif
  // ─── Go ───────────────────────────────────────────────────────────
  loadConfig()
})()
</script>
</body>
</html>
