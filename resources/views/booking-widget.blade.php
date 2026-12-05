<!DOCTYPE html>
<html lang="{{ $lang }}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="booking-release" content="2026-11-16.1">
<meta name="theme-color" content="{{ \App\Support\CssColor::safe($color) }}">
<title>Book Your Stay</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap');

:root {
  --primary: {{ \App\Support\CssColor::safe($color) }};
  --primary-hover: color-mix(in srgb, var(--primary) 85%, #000);
  --primary-light: color-mix(in srgb, var(--primary) 12%, transparent);
  --bg: #faf8f5;
  --surface: #ffffff;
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
  --border: #2c2c2c;
  --text: #f5f5f5;
  --text-secondary: #8e8e93;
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

/* Layout */
.widget{max-width:980px;margin:0 auto;padding:20px 16px}
.page-layout{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;align-items:start}
@media(max-width:780px){.page-layout{grid-template-columns:1fr}}

/* Header */
.widget-header{display:flex;align-items:center;gap:12px;margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid var(--border)}
.widget-header img{height:36px;width:auto;border-radius:6px}
.widget-header .prop-name{font-size:18px;font-weight:700;letter-spacing:-.02em}

/* Step indicator */
.stepper{display:flex;align-items:flex-start;justify-content:center;gap:0;margin-bottom:28px;padding:0 8px}
.stepper-item{display:flex;flex-direction:column;align-items:center;flex:1;position:relative}
.stepper-item:not(:last-child)::after{content:'';position:absolute;top:15px;left:calc(50% + 18px);right:calc(-50% + 18px);height:2px;background:var(--border);transition:background .4s}
.stepper-item:not(:last-child).done::after{background:var(--primary)}
.step-circle{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;border:2px solid var(--border);background:var(--surface);color:var(--text-secondary);transition:all .3s;position:relative;z-index:1}
.stepper-item.active .step-circle{border-color:var(--primary);background:var(--primary);color:#fff}
.stepper-item.done .step-circle{border-color:var(--primary);background:var(--primary);color:#fff}
.step-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary);margin-top:6px;text-align:center;white-space:nowrap}
.stepper-item.active .step-label{color:var(--primary)}
.stepper-item.done .step-label{color:var(--primary)}

/* Cards */
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:24px;margin-bottom:16px;box-shadow:var(--shadow-sm);transition:box-shadow .2s}
.card-title{font-size:18px;font-weight:700;letter-spacing:-.01em;margin-bottom:4px}
.card-sub{font-size:13px;color:var(--text-secondary);margin-bottom:20px}

/* Form fields */
.field{margin-bottom:16px}
.field label{display:block;font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:6px}
.field input,.field select,.field textarea{width:100%;padding:10px 14px;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text);font-size:14px;outline:none;transition:border-color .2s,box-shadow .2s}
.field input:focus,.field select:focus,.field textarea:focus{border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-light)}
.field select{appearance:none;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 12px center}
.field textarea{resize:vertical;min-height:72px}
.extra-rate{display:block;margin-top:3px;font-size:11px;font-weight:400;color:var(--text-secondary)}
.extra-info{min-width:0;overflow-wrap:anywhere}
.extra-price{max-width:45%;white-space:normal;text-align:right}
.booking-status{padding:16px;border:1px solid var(--border);border-radius:12px;background:var(--primary-light);margin:16px 0;font-size:14px}
button:focus-visible,[role="button"]:focus-visible,[role="checkbox"]:focus-visible{outline:3px solid var(--primary);outline-offset:4px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}.confetti-container{display:none}}
.row{display:grid;grid-template-columns:1fr 1fr;gap:14px}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:12px 20px;border:none;border-radius:10px;font-size:14px;font-weight:600;transition:all .2s;text-decoration:none}
.btn-primary{background:var(--primary);color:#fff}
.btn-primary:hover{background:var(--primary-hover);transform:translateY(-1px);box-shadow:var(--shadow)}
.btn-outline{background:transparent;color:var(--text);border:1px solid var(--border)}
.btn-outline:hover{border-color:var(--text-secondary);background:var(--primary-light)}
.btn:disabled{opacity:.5;cursor:not-allowed;transform:none!important}
/* Per-org button-style override (data-button-style: 'outline' | 'soft' | 'filled' default) */
[data-button-style="outline"] .btn-primary{background:transparent;color:var(--primary);border:1.5px solid var(--primary)}
[data-button-style="outline"] .btn-primary:hover{background:var(--primary-light)}
[data-button-style="soft"] .btn-primary{background:var(--primary-light);color:var(--primary)}
[data-button-style="soft"] .btn-primary:hover{background:color-mix(in srgb, var(--primary) 22%, transparent)}
.btn-row{display:flex;gap:12px;margin-top:20px}
.btn-row .btn{flex:1}

/* Room cards — horizontal layout (image left, info right) */
.room-card{display:flex;border:2px solid var(--border);border-radius:var(--radius);overflow:hidden;margin-bottom:16px;transition:all .3s;cursor:pointer;background:var(--surface)}
.room-card:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border));box-shadow:var(--shadow-lg);transform:translateY(-2px)}
.room-card.selected{border-color:var(--primary);box-shadow:0 0 0 2px var(--primary)}
.room-hero{width:280px;min-height:240px;background:var(--border);position:relative;overflow:hidden;flex-shrink:0}
.room-hero img{width:100%;height:100%;object-fit:cover;transition:transform .4s}
.room-card:hover .room-hero img{transform:scale(1.03)}
.room-hero-placeholder{width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);opacity:.4}
/* Room photo carousel (arrows only) */
.room-hero-track{display:flex;height:100%;width:100%;transition:transform .3s ease}
.room-hero-slide{flex:0 0 100%;width:100%;height:100%;object-fit:cover}
.room-hero-nav{position:absolute;top:50%;transform:translateY(-50%);width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.9);border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:22px;line-height:1;color:#222;box-shadow:0 2px 8px rgba(0,0,0,.25);z-index:3;opacity:0;transition:opacity .2s;padding:0}
.room-hero:hover .room-hero-nav{opacity:1}
.room-hero-nav.prev{left:8px}
.room-hero-nav.next{right:8px}
@media(max-width:600px){.room-hero-nav{opacity:.92;width:34px;height:34px}}
.room-tags{position:absolute;top:10px;left:10px;display:flex;gap:5px;flex-wrap:wrap}
.room-tag{padding:3px 9px;background:rgba(255,255,255,.92);backdrop-filter:blur(4px);border-radius:20px;font-size:10px;font-weight:600;color:#1a1a1a}
.room-body{padding:18px;display:flex;flex-direction:column;flex:1;min-width:0}
.room-name{font-family:var(--font-display);font-size:1.4rem;font-weight:600;margin-bottom:4px;line-height:1.2}
.room-specs{display:flex;gap:10px;font-size:11px;color:var(--text-secondary);margin:5px 0 8px;flex-wrap:wrap}
.room-spec{display:flex;align-items:center;gap:4px}
.room-spec svg{flex-shrink:0}
.room-desc{font-size:12px;color:var(--text-secondary);line-height:1.5;margin-bottom:10px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.room-amenities{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.room-amenity{display:flex;align-items:center;gap:5px;font-size:10px;color:var(--text-secondary);font-weight:500;padding:3px 8px;background:color-mix(in srgb, var(--primary) 6%, transparent);border-radius:6px}
.room-amenity svg{flex-shrink:0;color:var(--primary);opacity:.7;width:13px;height:13px}
.room-footer{display:flex;align-items:center;justify-content:space-between;margin-top:auto;padding-top:12px;border-top:1px solid var(--border)}
.room-pricing{display:flex;align-items:baseline;gap:5px}
.room-price{font-size:20px;font-weight:700;color:var(--primary)}
.room-price-unit{font-size:11px;color:var(--text-secondary)}
.room-total{font-size:10px;color:var(--text-secondary);margin-left:3px}
.room-select-btn{padding:9px 20px;border-radius:10px;font-size:12px;font-weight:600;border:2px solid var(--primary);background:transparent;color:var(--primary);transition:all .2s;white-space:nowrap}
.room-card.selected .room-select-btn,.room-select-btn:hover{background:var(--primary);color:#fff}
@media(max-width:600px){.room-card{flex-direction:column}.room-hero{width:100%;min-height:180px}}

/* Summary sidebar with hero */
.summary-sidebar{position:sticky;top:16px}
.summary-hero{position:relative;height:180px;border-radius:var(--radius) var(--radius) 0 0;overflow:hidden;background:var(--border)}
.summary-hero img{width:100%;height:100%;object-fit:cover}
.summary-hero-overlay{position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.6) 0%,transparent 60%)}
.summary-hero-title{position:absolute;bottom:14px;left:16px;right:16px;color:#fff;font-family:var(--font-display);font-size:1.25rem;font-weight:600;text-shadow:0 1px 3px rgba(0,0,0,.4)}

/* Extras */
.extra-card{display:flex;align-items:stretch;gap:0;padding:0;border:2px solid var(--border);border-radius:var(--radius);margin-bottom:14px;transition:all .25s;cursor:pointer;overflow:hidden;background:var(--surface)}
.extra-card:hover{border-color:color-mix(in srgb, var(--primary) 50%, var(--border));box-shadow:var(--shadow-lg);transform:translateY(-1px)}
.extra-hero{width:180px;min-height:140px;background:var(--border);position:relative;overflow:hidden;flex-shrink:0}
.extra-hero img{width:100%;height:100%;object-fit:cover;transition:transform .4s;display:block}
.extra-card:hover .extra-hero img{transform:scale(1.04)}
.extra-body{display:flex;align-items:center;gap:14px;padding:14px 16px;flex:1;min-width:0}
@media(max-width:600px){.extra-card{flex-direction:column}.extra-hero{width:100%;min-height:140px}}
.extra-card.checked{border-color:var(--primary);background:var(--primary-light)}
.extra-check{width:22px;height:22px;border-radius:6px;border:2px solid var(--border);display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .2s}
.extra-card.checked .extra-check{background:var(--primary);border-color:var(--primary)}
.extra-info{flex:1;min-width:0}
.extra-name{font-size:14px;font-weight:600}
.extra-desc{font-size:12px;color:var(--text-secondary)}
.extra-price{font-size:14px;font-weight:700;color:var(--primary);white-space:nowrap}

/* Details layout */
.details-grid{display:grid;grid-template-columns:1fr 280px;gap:16px}
@media(max-width:780px){
  .details-grid{grid-template-columns:1fr}
  .details-grid .summary-card{order:-1}
  .row{grid-template-columns:1fr}
  .stepper{gap:0;padding:0}
  .step-label{font-size:9px}
  .room-card{grid-template-columns:1fr}
  .room-hero{height:200px}
}

/* Summary sidebar */
.summary-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:20px;box-shadow:var(--shadow-sm);position:sticky;top:16px}
.summary-card h3{font-size:15px;font-weight:700;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border)}
.summary-line{display:flex;justify-content:space-between;padding:5px 0;font-size:13px;color:var(--text-secondary)}
.summary-line span:last-child{font-weight:500;color:var(--text)}
.summary-total{display:flex;justify-content:space-between;padding-top:12px;margin-top:10px;border-top:2px solid var(--border);font-size:17px;font-weight:700}
.summary-total span:last-child{color:var(--primary)}

/* Error */
.error-box{background:var(--error-bg);border:1px solid color-mix(in srgb, var(--error) 20%, transparent);border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:13px;color:var(--error);display:flex;align-items:center;gap:8px}

/* Success */
.success-wrap{text-align:center;padding:40px 20px}
.success-icon{width:64px;height:64px;border-radius:50%;background:var(--success-bg);display:inline-flex;align-items:center;justify-content:center;margin-bottom:20px;animation:scaleIn .4s ease-out}
.success-icon svg{color:var(--success);width:32px;height:32px}
.success-wrap h2{font-size:22px;font-weight:700;margin-bottom:8px}
.success-wrap p{color:var(--text-secondary);font-size:14px;max-width:380px;margin:0 auto}
.success-ref{display:inline-block;margin-top:16px;padding:10px 20px;background:var(--primary-light);border:1px solid color-mix(in srgb, var(--primary) 25%, transparent);border-radius:8px;font-family:'SF Mono',SFMono-Regular,Consolas,monospace;font-size:16px;font-weight:600;letter-spacing:1.5px;color:var(--primary)}

/* Shimmer loading */
.shimmer{background:linear-gradient(90deg,var(--border) 25%,color-mix(in srgb, var(--border) 50%, var(--surface)) 50%,var(--border) 75%);background-size:200% 100%;animation:shimmer 1.5s ease-in-out infinite;border-radius:8px}
@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.shimmer-line{height:14px;margin-bottom:10px;border-radius:6px}
.shimmer-block{height:80px;margin-bottom:12px}
.shimmer-circle{width:30px;height:30px;border-radius:50%}

/* Confetti */
@keyframes scaleIn{0%{transform:scale(0);opacity:0}60%{transform:scale(1.15)}100%{transform:scale(1);opacity:1}}
@keyframes confettiDrop{0%{transform:translateY(-20px) rotate(0deg);opacity:1}100%{transform:translateY(60px) rotate(360deg);opacity:0}}
.confetti-container{position:relative;height:0;overflow:visible}
.confetti-piece{position:absolute;width:8px;height:8px;border-radius:2px;animation:confettiDrop 1.2s ease-out forwards;opacity:0}

/* Step transition — only animate on actual step change */
.step-content{animation:fadeSlideIn .35s ease-out}
.step-content-static{}
@keyframes fadeSlideIn{0%{opacity:0;transform:translateY(12px)}100%{opacity:1;transform:translateY(0)}}

/* Powered by */
.powered{text-align:center;padding:16px 0 4px;font-size:11px;color:var(--text-secondary);opacity:.5}
.powered a{color:var(--text-secondary);text-decoration:none}
.powered a:hover{text-decoration:underline}

/* Calendar date picker */
.date-trigger{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--surface);border:1px solid var(--border);border-radius:8px;cursor:pointer;transition:all .2s;font-size:14px;color:var(--text);width:100%;text-align:left}
.date-trigger:hover{border-color:var(--primary)}
.date-trigger.active{border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-light)}
.date-trigger svg{flex-shrink:0;color:var(--text-secondary)}
.date-trigger .date-text{flex:1}
.date-trigger .date-label{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary);display:block;margin-bottom:2px}
.date-trigger .date-value{font-weight:600}
.date-trigger .date-placeholder{color:var(--text-secondary);font-weight:400}

.cal-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.3);z-index:1000;display:flex;align-items:flex-start;justify-content:center;padding-top:10vh;animation:fadeIn .15s}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
.cal-popup{background:var(--surface);border-radius:16px;box-shadow:var(--shadow-lg);border:1px solid var(--border);padding:24px;max-width:640px;width:95%;max-height:80vh;overflow-y:auto;animation:slideUp .2s ease-out}
@keyframes slideUp{from{transform:translateY(16px);opacity:0}to{transform:translateY(0);opacity:1}}

.cal-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}
.cal-header h3{font-size:16px;font-weight:700}
.cal-close{width:32px;height:32px;display:flex;align-items:center;justify-content:center;border:none;background:transparent;color:var(--text-secondary);border-radius:8px;font-size:18px;cursor:pointer}
.cal-close:hover{background:var(--primary-light);color:var(--text)}

.cal-months{display:grid;grid-template-columns:1fr 1fr;gap:24px}
@media(max-width:520px){.cal-months{grid-template-columns:1fr}}
.cal-month-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.cal-month-title{font-size:14px;font-weight:600}
.cal-nav{width:28px;height:28px;display:flex;align-items:center;justify-content:center;border:1px solid var(--border);background:var(--surface);border-radius:6px;cursor:pointer;color:var(--text-secondary);font-size:12px}
.cal-nav:hover{border-color:var(--primary);color:var(--primary)}

.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:0}
.cal-dow{font-size:10px;font-weight:600;text-transform:uppercase;color:var(--text-secondary);text-align:center;padding:4px 0 8px;letter-spacing:.5px}
.cal-day{text-align:center;padding:2px;position:relative;cursor:pointer;border:0;background:transparent;color:inherit;font:inherit}
body.calendar-open{overflow:hidden}
.cal-day.empty{cursor:default}
.cal-day.disabled{cursor:not-allowed;opacity:.35}
.cal-day.sold-out{cursor:not-allowed;pointer-events:none}
.cal-day.sold-out .day-inner{background:transparent;color:var(--text-secondary);opacity:.45}
.cal-day.sold-out .day-num{text-decoration:line-through;color:var(--text-secondary)}
.cal-day.sold-out .day-price{display:none}
.cal-day.sold-out::after{content:"";position:absolute;left:50%;bottom:6px;transform:translateX(-50%);width:4px;height:4px;border-radius:50%;background:var(--text-secondary);opacity:.45}
/* Sold-out days that ARE a valid checkout candidate (user has picked
   check-in and clicking this would set checkout). Hotel convention:
   the checkout day doesn't need inventory — guests leave in the
   morning, so a fully-booked-for-the-night day can still be a valid
   end-of-stay. Bumps opacity, restores cursor + pointer events, and
   shows a subtle "checkout" tooltip on hover. */
.cal-day.sold-out.checkout-eligible{cursor:pointer;pointer-events:auto}
.cal-day.sold-out.checkout-eligible .day-inner{opacity:.75}
.cal-day.sold-out.checkout-eligible:hover .day-inner{background:var(--primary-light);opacity:1}
.cal-day.sold-out.checkout-eligible:hover .day-num{color:var(--primary)}
.cal-day .day-inner{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:42px;border-radius:8px;transition:all .15s;padding:3px 0}
.cal-day:not(.empty):not(.disabled):not(.sold-out):hover .day-inner{background:var(--primary-light)}
.cal-day .day-num{font-size:13px;font-weight:500;line-height:1.2}
.cal-day .day-price{font-size:9px;color:var(--text-secondary);font-weight:500;line-height:1.2;margin-top:1px}
.cal-day .day-price.cheap{color:var(--success)}

/* Range selection states */
.cal-day.range-start .day-inner{background:var(--primary);color:#fff;border-radius:8px 0 0 8px}
.cal-day.range-start .day-price{color:rgba(255,255,255,.7)}
.cal-day.range-end .day-inner{background:var(--primary);color:#fff;border-radius:0 8px 8px 0}
.cal-day.range-end .day-price{color:rgba(255,255,255,.7)}
.cal-day.range-start.range-end .day-inner{border-radius:8px}
.cal-day.in-range .day-inner{background:var(--primary-light);border-radius:0}
.cal-day.in-range .day-num{color:var(--primary)}

.cal-footer{display:flex;align-items:center;justify-content:space-between;margin-top:20px;padding-top:16px;border-top:1px solid var(--border)}
.cal-footer .cal-summary{font-size:13px;color:var(--text-secondary)}
.cal-footer .cal-summary strong{color:var(--text);font-weight:600}
.cal-footer .cal-apply{padding:10px 24px;border:none;border-radius:8px;font-size:13px;font-weight:600;background:var(--primary);color:#fff;cursor:pointer;transition:all .2s}
.cal-footer .cal-apply:hover{opacity:.9}
.cal-footer .cal-apply:disabled{opacity:.4;cursor:not-allowed}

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

  /* Stepper: hide labels, compact circles, even spacing */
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
  .date-trigger{padding:12px 14px;min-height:58px;font-size:15px}
  .date-trigger .date-value{font-size:15px}

  /* Buttons: bigger tap area */
  .btn{padding:14px 20px;font-size:15px;min-height:50px;border-radius:12px}

  /* Dock the per-step .btn-row to a fixed footer CTA (Back + Continue) */
  .btn-row{position:fixed;left:0;right:0;bottom:0;margin:0;z-index:60;flex-direction:row;gap:10px;padding:12px 14px calc(12px + env(safe-area-inset-bottom,0));background:var(--surface);border-top:1px solid var(--border);box-shadow:0 -4px 14px rgba(0,0,0,.08)}
  .btn-row .btn{flex:1;margin:0;padding:13px 16px;min-height:52px}
  .btn-row .btn-outline{flex:0 0 38%}
  .btn-row .btn:only-child{flex:1}
  /* Reserve space so docked bar never overlaps the bottom of scrollable content */
  body:has(.btn-row){padding-bottom:calc(92px + env(safe-area-inset-bottom,0))}

  /* Hide duplicate CTAs inside the top sticky summary on mobile — the docked
     btn-row is now the single primary action (search step has no btn-row so
     the inline #w-search button stays in flow). */
  .summary-card .btn{display:none}

  /* Forms: single column */
  .row{grid-template-columns:1fr;gap:12px}

  /* Rooms: stacked (already kicks in ≤600px; re-assert for safety) */
  .room-card{flex-direction:column;border-width:1.5px}
  .room-hero{width:100%;min-height:180px;height:200px}
  .room-body{padding:16px}
  .room-name{font-size:1.3rem}
  .room-footer{flex-wrap:wrap;gap:10px}
  .room-select-btn{padding:12px 20px;min-height:46px;font-size:13px;flex:1}

  /* Extras */
  .extra-card{flex-direction:column;border-width:1.5px}
  .extra-hero{width:100%;min-height:130px}
  .extra-body{padding:14px 16px}

  /* Summary: reorder to the top of mobile layout, compact + sticky while scrolling */
  .page-layout>.summary-sidebar{order:-1}
  .details-grid>.summary-card{order:-1}
  .summary-sidebar{position:static}
  .summary-card{position:sticky;top:0;z-index:40;margin:-12px -12px 14px;border-radius:0 0 16px 16px;padding:14px 16px;box-shadow:0 4px 14px rgba(0,0,0,.08);border-top:none;border-left:none;border-right:none}
  .summary-hero{display:none}
  .summary-card h3{font-size:13px;margin-bottom:8px;padding-bottom:6px}
  .summary-line{font-size:12px;padding:3px 0}
  .summary-total{font-size:15px;padding-top:8px;margin-top:6px}

  /* Calendar becomes a bottom-sheet modal */
  .cal-overlay{padding:0;align-items:flex-end;background:rgba(0,0,0,.4)}
  .cal-popup{width:100%;max-width:none;max-height:94vh;border-radius:20px 20px 0 0;padding:12px 14px 24px;animation:slideUpSheet .28s cubic-bezier(.2,.9,.3,1)}
  .cal-popup::before{content:'';display:block;width:40px;height:4px;background:var(--border);border-radius:2px;margin:4px auto 14px}
  .cal-header{margin-bottom:14px}
  .cal-header h3{font-size:15px}
  .cal-months{grid-template-columns:1fr;gap:18px}
  .cal-day .day-inner{min-height:48px;padding:5px 0}
  .cal-day .day-num{font-size:14px}
  .cal-footer{flex-direction:column;align-items:stretch;gap:10px;padding-top:14px}
  .cal-footer .cal-summary{text-align:center;order:2}
  .cal-footer .cal-apply{width:100%;padding:14px 20px;font-size:15px;min-height:50px;order:1}

  @keyframes slideUpSheet{from{transform:translateY(100%)}to{transform:translateY(0)}}

  /* Details two-col grid → single column (already in 780px block; reasserted) */
  .details-grid{grid-template-columns:1fr}

  /* Success screen tightens */
  .success-wrap{padding:32px 16px}
  .success-wrap h2{font-size:20px}
}
</style>
</head>
<body>
<div class="widget" id="app">
  <div style="padding:60px 0;text-align:center">
    <div class="shimmer shimmer-line" style="width:60%;margin:0 auto 20px"></div>
    <div class="shimmer shimmer-line" style="width:40%;margin:0 auto 20px"></div>
    <div class="shimmer shimmer-block" style="max-width:400px;margin:0 auto"></div>
  </div>
</div>

<script>
;(function(){
'use strict';

var ORG_ID   = @json($orgId);
var API_BASE = @json($apiBase);
var LANG     = @json($lang);
var THEME    = @json($theme ?? 'light');
var CURRENCY = 'EUR';

/* --- Prefill from query params (used when widget is loaded inside the
       member mobile app's WebView so the guest doesn't retype contact info) */
@php
// A query value goes into a variable first, and the directive below is handed
// the VARIABLE with its flags named. Writing request('prefill_name', '')
// straight into the directive looks the same and is not: Blade splits the
// directive's argument at commas, so the '' default landed where the flags
// go, the flags became 512 and Blade's own HEX escaping was lost. A link with
// "<!--<script>" in one of these values then left this whole script unrun.
// The flags are Blade's defaults plus JSON_PARTIAL_OUTPUT_ON_ERROR, which is
// what that accidental 512 was: bytes that are not UTF-8 are written as null,
// not as nothing (a syntax error). Only the spelling of the literal changes,
// never its value. This block starts at the margin and prints nothing, so
// the page's bytes are what they were.
// tests/Feature/Security/WidgetQueryValueScriptTest.php
$jsQueryFlags = JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT | JSON_PARTIAL_OUTPUT_ON_ERROR;
// A list (?prefill_name[]=x) is not a name: it reads as not given. The script
// below calls .trim() on the name, and on a list that stopped it.
$prefillName  = request('prefill_name', '');
$prefillEmail = request('prefill_email', '');
$prefillPhone = request('prefill_phone', '');
$prefillName  = is_array($prefillName) ? '' : $prefillName;
$prefillEmail = is_array($prefillEmail) ? '' : $prefillEmail;
$prefillPhone = is_array($prefillPhone) ? '' : $prefillPhone;
$sourceTag    = request('source', '');
@endphp
var PREFILL_NAME  = @json($prefillName, $jsQueryFlags);
var PREFILL_EMAIL = @json($prefillEmail, $jsQueryFlags);
var PREFILL_PHONE = @json($prefillPhone, $jsQueryFlags);
var PREFILL_FIRST = (PREFILL_NAME || '').trim().split(/\s+/)[0] || '';
var PREFILL_LAST  = (PREFILL_NAME || '').trim().split(/\s+/).slice(1).join(' ');
var SOURCE_TAG    = @json($sourceTag, $jsQueryFlags);

/* Industry Platform Plan Phase 9 — industry-aware UI vocabulary.
   The /book/{token} route resolves the org's industry and passes a
   BookingWidgetVocab::for($industry) map into this view. Hotel orgs
   receive the legacy English strings verbatim (back-compat). Beauty
   / medical / restaurant get their own labels. The renderer below
   references VOCAB.* instead of hardcoded literals. */
{{-- Build the default vocab in a PHP variable, then pass the VARIABLE to
     @json. Do NOT pass an inline array literal straight to @json(...): Blade's
     @json directive runs explode(',') on its argument to read the optional
     options/depth params, so the commas inside the array get consumed as those
     params and the array is truncated at compile time — producing
     "Unclosed '[' does not match ')'" and a 500 on every widget render. --}}
@php
$vocabDefault = [
  'steps_no_pay'     => ['Dates & Guests', 'Rooms & Rates', 'Extras', 'Details & Confirm'],
  'steps_pay'        => ['Dates & Guests', 'Rooms & Rates', 'Extras', 'Guest Details', 'Payment'],
  'search_title'     => 'Find Your Perfect Stay',
  'search_sub'       => 'Select your dates and guests to see available rooms',
  'extras_title'     => 'Enhance Your Stay',
  'details_title'    => 'Guest Details',
  'check_in'         => 'Check-in',
  'check_out'        => 'Check-out',
  'adults'           => 'Adults',
  'children'         => 'Children',
  'select_date'      => 'Select date',
  'search_button'    => 'Search Rooms',
  'searching'        => 'Searching…',
  'continue'         => 'Continue',
  'continue_payment' => 'Continue to Payment',
];
@endphp
var VOCAB = @json($vocab ?? $vocabDefault);
var INDUSTRY = @json($industry ?? 'hotel');

/* --- State --- */
var state = {
  step: 1,
  config: null,
  style: null,
  loading: true,
  searching: false,
  error: null,
  checkIn: '',
  checkOut: '',
  adults: 2,
  children: 0,
  promo: '',
  available: [],
  selectedUnit: null,
  selectedExtras: {},
  quote: null,
  quoteLoading: false,
  firstName: PREFILL_FIRST,
  lastName: PREFILL_LAST,
  email: PREFILL_EMAIL,
  phone: PREFILL_PHONE,
  source: SOURCE_TAG || 'widget',
  requests: '',
  confirming: false,
  confirmation: null,
  // Payment (Stripe)
  paymentEnabled: false,
  stripePublishableKey: null,
  stripeInstance: null,
  stripeElements: null,
  cardElement: null,
  stripeReady: false,
  stripeRetried: false,
  paymentIntentClientSecret: null,
  paymentIntentId: null,
  paymentProcessing: false,
  paymentAuthorized: false,
  paymentUncertain: false,
  confirmationPending: false,
  paymentRecovery: null,
  paymentAttempted: false,
  returnNotice: null,
  paymentError: null,
  calendarOpen: false,
  calendarPrices: {},
  calendarAvailability: {},   // YYYY-MM-DD => true|false (false = every room sold out)
  calendarPricesLoading: false,
  calendarMonth: new Date().getMonth(),
  calendarYear: new Date().getFullYear(),
  pickingCheckout: false
};

var $app = document.getElementById('app');
/* Phase 9 — step bar labels driven by VOCAB. Hotel orgs receive the
   legacy strings; non-hotel orgs receive industry-aware step names
   ('Date & Time' / 'Treatments' / 'Patient Details' / etc.). */
var STEPS_NO_PAY = (VOCAB.steps_no_pay || ['Dates & Guests','Rooms & Rates','Extras','Details & Confirm']);
var STEPS_PAY = (VOCAB.steps_pay || ['Dates & Guests','Rooms & Rates','Extras','Guest Details','Payment']);
function getSteps() { return state.paymentEnabled ? STEPS_PAY : STEPS_NO_PAY; }
function successStep() { return state.paymentEnabled ? 6 : 5; }

/* Fallback images for known ForRest room names */
var ASSETS_BASE = API_BASE.replace(/\/api$/, '') + '/assets/images/';
var FALLBACK_IMAGES = {
  'ForRest DeLuxe House': 'ForRest-DeLuxe-House.jpg',
  'ForRest Lodge': 'ForRest_Lodge.jpg',
  'ForRest No.5': 'ForRest_No5.jpg',
  'ForRest Sauna Lodge': 'ForRest_Sauna_Lodge.jpg',
  'ForRest Tiny House': 'ForRest_Tiny_House.jpg',
  'Sauna House': 'ForRest_Sauna_house.jpg'
};

/* Resolve a stored image URL (admin uploads land at /storage/...) to an absolute URL the widget host can fetch. */
function resolveStorageImage(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  var origin = API_BASE.replace(/\/api$/, '');
  return origin + (url.charAt(0) === '/' ? url : '/' + url);
}

function getRoomImage(unit) {
  if (unit.image) return unit.image;
  var name = unit.name || '';
  // Exact match first
  if (FALLBACK_IMAGES[name]) return ASSETS_BASE + FALLBACK_IMAGES[name];
  // Partial match
  var lower = name.toLowerCase();
  if (lower.indexOf('deluxe') >= 0) return ASSETS_BASE + 'ForRest-DeLuxe-House.jpg';
  if (lower.indexOf('tiny') >= 0) return ASSETS_BASE + 'ForRest_Tiny_House.jpg';
  if (lower.indexOf('sauna') >= 0 && lower.indexOf('lodge') >= 0) return ASSETS_BASE + 'ForRest_Sauna_Lodge.jpg';
  if (lower.indexOf('sauna') >= 0) return ASSETS_BASE + 'ForRest_Sauna_house.jpg';
  if (lower.indexOf('lodge') >= 0) return ASSETS_BASE + 'ForRest_Lodge.jpg';
  if (lower.indexOf('no.5') >= 0 || lower.indexOf('no5') >= 0) return ASSETS_BASE + 'ForRest_No5.jpg';
  return ASSETS_BASE + 'ForRest_Lodge.jpg';
}

function getRoomImages(unit) {
  // Ordered list: cover (existing behavior incl. name-based fallback) + gallery.
  var list = [getRoomImage(unit)];
  if (unit.gallery && unit.gallery.length) {
    unit.gallery.forEach(function(g) {
      if (!g) return;
      var r = resolveStorageImage(g);
      if (list.indexOf(r) === -1) list.push(r);
    });
  }
  return list;
}

function getRoomAmenities(unit) {
  var name = (unit.name || '').toLowerCase();
  var desc = (unit.description || '').toLowerCase();
  var all = name + ' ' + desc;
  var amenities = [];
  var has = function(kw) { return all.indexOf(kw) >= 0; };
  if (has('kitchen') || has('cook') || has('kitchenette')) amenities.push({icon: 'kitchen', label: 'Kitchen'});
  if (has('sauna')) amenities.push({icon: 'sauna', label: 'Sauna'});
  if (has('jacuzzi') || has('hot tub')) amenities.push({icon: 'jacuzzi', label: 'Jacuzzi'});
  if (has('bbq') || has('grill') || has('fireplace')) amenities.push({icon: 'bbq', label: 'BBQ'});
  if (has('terrace') || has('deck') || has('balcony')) amenities.push({icon: 'terrace', label: 'Terrace'});
  if (has('garden') || has('forest') || has('nature') || has('forrest')) amenities.push({icon: 'nature', label: 'Nature stay'});
  if (has('wifi') || has('wi-fi')) amenities.push({icon: 'wifi', label: 'WiFi'});
  if (has('parking')) amenities.push({icon: 'parking', label: 'Parking'});
  // Defaults for ForRest-type properties
  if (!amenities.some(function(a){ return a.label === 'Nature stay'; })) amenities.push({icon: 'nature', label: 'Nature stay'});
  if (amenities.length < 3) amenities.push({icon: 'wifi', label: 'Free WiFi'});
  if (amenities.length < 4) amenities.push({icon: 'parking', label: 'Free parking'});
  return amenities;
}

function getRoomTags(unit) {
  var name = (unit.name || '').toLowerCase();
  var desc = (unit.description || '').toLowerCase();
  var all = name + ' ' + desc;
  var tags = [];
  if (all.indexOf('forest') >= 0) tags.push('Forest view');
  if (all.indexOf('lake') >= 0 || all.indexOf('water') >= 0) tags.push('Lake view');
  if (all.indexOf('deluxe') >= 0 || all.indexOf('luxury') >= 0) tags.push('Deluxe');
  if (all.indexOf('private') >= 0) tags.push('Private');
  if (all.indexOf('family') >= 0) tags.push('Family');
  if (unit.max_guests && unit.max_guests >= 4) tags.push('Spacious');
  return tags;
}

function svgAmenity(icon) {
  var svgs = {
    kitchen: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2h3v10H3zM18 2h3v10h-3zM10 2v6a2 2 0 004 0V2M12 12v10M3 12h18"/></svg>',
    sauna: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 10c0 0-1 2-1 4s1 4 1 4M12 10c0 0-1 2-1 4s1 4 1 4M17 10c0 0-1 2-1 4s1 4 1 4M4 20h16M8 4a2 2 0 114 0"/></svg>',
    jacuzzi: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12h20M4 12v6a2 2 0 002 2h12a2 2 0 002-2v-6M6 12V6a2 2 0 014 0v1M9 4c1-1 3-1 4 0"/></svg>',
    bbq: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="10" r="6"/><path d="M12 16v4M8 20h8M9 6c0-2 6-2 6 0"/></svg>',
    wifi: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 12.55a11 11 0 0114 0M8.53 16.11a6 6 0 016.95 0"/><circle cx="12" cy="20" r="1"/></svg>',
    parking: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 17V7h4a3 3 0 010 6H9"/></svg>',
    terrace: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2L2 7h20zM2 7v15h20V7M8 22V10M16 22V10"/></svg>',
    nature: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 20V8M8 14l4-6 4 6M6 18l6-8 6 8M4 22h16"/></svg>'
  };
  return svgs[icon] || '';
}

/* --- API --- */
function apiGet(path, params) {
  params = params || {};
  params.org = ORG_ID;
  var qs = Object.keys(params).map(function(k){ return k+'='+encodeURIComponent(params[k]); }).join('&');
  return fetch(API_BASE + '/v1/booking/' + path + '?' + qs, { headers: { Accept: 'application/json' } }).then(readApiResponse);
}
function readApiResponse(response) {
  return response.json().then(function(data) {
    if (!response.ok && !data.error) data.error = Object.values(data.errors || {}).flat()[0] || data.message || 'This request could not be completed. Please try again.';
    return data;
  });
}
function apiPost(path, body) {
  body = body || {};
  body.org = ORG_ID;
  return fetch(API_BASE + '/v1/booking/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Org-Token': ORG_ID },
    body: JSON.stringify(body)
  }).then(readApiResponse);
}

var _lastStep = 0;
var _lastCalendarOpen = false;

/* --- Render --- */
function render() {
  var stepChanged = state.step !== _lastStep;
  _lastStep = state.step;
  var calendarChanged = state.calendarOpen !== _lastCalendarOpen;
  _lastCalendarOpen = state.calendarOpen;
  var focused = document.activeElement;
  var focusId = focused && focused.id;
  var focusedChoice = focused && focused.closest ? focused.closest('[data-unit], [data-extra-card], [data-combo], [data-date]') : null;
  var choiceKey = focusedChoice ? ['data-unit', 'data-extra-card', 'data-combo', 'data-date'].find(function(k) { return focusedChoice.hasAttribute(k); }) : null;
  var choiceValue = choiceKey ? focusedChoice.getAttribute(choiceKey) : null;

  var html = '';

  // Header
  if (state.style) {
    html += '<div class="widget-header">';
    if (state.style.show_logo && state.style.logo_url) {
      html += '<img src="' + esc(state.style.logo_url) + '" alt="">';
    }
    if (state.style.property_name) {
      html += '<span class="prop-name">' + esc(state.style.property_name) + '</span>';
    }
    html += '</div>';
  }

  // Stepper (hide on success)
  var steps = getSteps();
  var sStep = successStep();
  if (state.step < sStep) {
    html += '<div class="stepper" role="list" aria-label="Booking progress">';
    for (var i = 0; i < steps.length; i++) {
      var cls = (i + 1) < state.step ? 'stepper-item done' : ((i + 1) === state.step ? 'stepper-item active' : 'stepper-item');
      html += '<div class="' + cls + '" role="listitem"' + ((i + 1) === state.step ? ' aria-current="step"' : '') + '>';
      html += '<div class="step-circle">' + ((i + 1) < state.step ? svgCheck() : (i + 1)) + '</div>';
      html += '<div class="step-label">' + steps[i] + '</div>';
      html += '</div>';
    }
    html += '</div>';
  }

  // Content — only animate on actual step changes
  html += '<div class="' + (stepChanged ? 'step-content' : 'step-content-static') + '">';
  if (state.loading) {
    html += renderShimmer();
  } else if (state.step === 1) {
    html += renderSearch();
  } else if (state.step === 2) {
    html += renderRooms();
  } else if (state.step === 3) {
    html += renderExtras();
  } else if (state.step === 4) {
    html += renderDetails();
  } else if (state.step === 5 && state.paymentEnabled) {
    html += renderPayment();
  } else if (state.step === successStep()) {
    html += renderSuccess();
  }
  html += '</div>';

  html += '<div class="powered">Powered by <a href="#">HotelTech</a></div>';

  $app.innerHTML = html;
  bindEvents();
  document.body.classList.toggle('calendar-open', state.calendarOpen);
  if (state.step === 5 && state.paymentEnabled) updatePayButton();
  if (stepChanged) window.scrollTo(0, 0);
  if (calendarChanged && state.calendarOpen) {
    var day = $app.querySelector('.cal-day.range-start:not(:disabled)') || $app.querySelector('.cal-day[data-date]:not(:disabled)');
    if (day) day.focus({ preventScroll: true });
  } else if (calendarChanged) {
    var trigger = document.getElementById(state.pickingCheckout ? 'w-co-trigger' : 'w-ci-trigger');
    if (trigger) trigger.focus({ preventScroll: true });
  } else if (stepChanged) {
    var heading = $app.querySelector('.card-title, .success-wrap h2');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
  } else {
    var restoreFocus = focusId ? document.getElementById(focusId) : null;
    if (!restoreFocus && choiceKey) restoreFocus = Array.from($app.querySelectorAll('[' + choiceKey + ']')).find(function(el) { return el.getAttribute(choiceKey) === choiceValue; });
    if (restoreFocus) restoreFocus.focus({ preventScroll: true });
  }
  notifyHeight();
}

/* --- Shimmer --- */
function renderShimmer() {
  var h = '<div class="card">';
  h += '<div class="shimmer shimmer-line" style="width:50%;height:20px;margin-bottom:12px"></div>';
  h += '<div class="shimmer shimmer-line" style="width:80%"></div>';
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:16px">';
  h += '<div class="shimmer" style="height:42px"></div><div class="shimmer" style="height:42px"></div>';
  h += '<div class="shimmer" style="height:42px"></div><div class="shimmer" style="height:42px"></div>';
  h += '</div>';
  h += '<div class="shimmer" style="height:44px;margin-top:16px"></div>';
  h += '</div>';
  return h;
}

/* --- Step 1: Search --- */
function renderSearch() {
  var today = (state.config && state.config.today) || new Date().toISOString().slice(0, 10);
  var h = '<div class="card">';
  /* Phase 9 — search step copy driven by VOCAB so beauty / medical /
     restaurant orgs see their industry's nouns. Hotel keeps the
     legacy English strings via the BookingWidgetVocab defaults. */
  h += '<div class="card-title">' + esc(VOCAB.search_title) + '</div>';
  h += '<div class="card-sub">' + esc(VOCAB.search_sub) + '</div>';
  if (state.error) h += errorHtml(state.error);
  if (state.returnNotice) h += errorHtml(state.returnNotice);

  // Date picker triggers
  h += '<div class="row">';
  h += '<div class="field"><label>' + esc(VOCAB.check_in) + '</label>';
  h += '<button class="date-trigger' + (state.calendarOpen && !state.pickingCheckout ? ' active' : '') + '" id="w-ci-trigger">';
  h += svgCalendar();
  h += '<div class="date-text"><span class="date-label">' + esc(VOCAB.check_in) + '</span>';
  h += state.checkIn ? '<span class="date-value">' + formatDate(state.checkIn) + '</span>' : '<span class="date-placeholder">' + esc(VOCAB.select_date) + '</span>';
  h += '</div></button></div>';

  h += '<div class="field"><label>' + esc(VOCAB.check_out) + '</label>';
  h += '<button class="date-trigger' + (state.calendarOpen && state.pickingCheckout ? ' active' : '') + '" id="w-co-trigger">';
  h += svgCalendar();
  h += '<div class="date-text"><span class="date-label">' + esc(VOCAB.check_out) + '</span>';
  h += state.checkOut ? '<span class="date-value">' + formatDate(state.checkOut) + '</span>' : '<span class="date-placeholder">' + esc(VOCAB.select_date) + '</span>';
  h += '</div></button></div></div>';

  h += '<div class="row">';
  h += field(esc(VOCAB.adults), selectHtml('w-adults', range(1, 10), state.adults));
  h += field(esc(VOCAB.children), selectHtml('w-children', range(0, 6), state.children));
  h += '</div>';
  if ((state.config || {}).promotions_enabled) h += field('Promo code (accommodation only)', '<input type="text" id="w-promo" maxlength="32" value="' + esc(state.promo) + '" placeholder="Enter code">');
  h += '<button class="btn btn-primary" id="w-search"' + (state.searching ? ' disabled' : '') + '>';
  h += state.searching ? spinner() + ' ' + esc(VOCAB.searching) : svgSearch() + ' ' + esc(VOCAB.search_button);
  h += '</button>';
  h += '</div>';

  // Calendar popup
  if (state.calendarOpen) {
    h += renderCalendar();
  }

  return h;
}

/* --- Calendar popup --- */
function renderCalendar() {
  var h = '<div class="cal-overlay" id="cal-overlay">';
  h += '<div class="cal-popup" role="dialog" aria-modal="true" aria-labelledby="booking-calendar-title">';

  // Header
  h += '<div class="cal-header">';
  h += '<h3 id="booking-calendar-title">' + (state.pickingCheckout ? 'Select check-out date' : 'Select check-in date') + '</h3>';
  h += '<button class="cal-close" id="cal-close" aria-label="Close date picker">&times;</button>';
  h += '</div>';

  // Two months
  h += '<div class="cal-months">';
  h += renderMonth(state.calendarYear, state.calendarMonth);
  var nextMonth = state.calendarMonth + 1;
  var nextYear = state.calendarYear;
  if (nextMonth > 11) { nextMonth = 0; nextYear++; }
  h += renderMonth(nextYear, nextMonth);
  h += '</div>';

  // Footer with summary
  h += '<div class="cal-footer">';
  var summaryText = '';
  if (state.checkIn && state.checkOut) {
    var n = nights();
    summaryText = '<strong>' + formatDate(state.checkIn) + '</strong> &mdash; <strong>' + formatDate(state.checkOut) + '</strong> &middot; ' + n + ' night' + (n > 1 ? 's' : '');
  } else if (state.checkIn) {
    summaryText = '<strong>' + formatDate(state.checkIn) + '</strong> &mdash; select check-out';
  } else {
    summaryText = 'Select your dates';
  }
  h += '<div class="cal-summary">' + summaryText + '</div>';
  h += '<button class="cal-apply" id="cal-apply"' + (state.checkIn && state.checkOut ? '' : ' disabled') + '>Apply</button>';
  h += '</div>';

  h += '</div></div>';
  return h;
}

// Can this sold-out date be picked as checkout? Requires a set check-in,
// actively choosing checkout, date strictly after check-in, and every NIGHT between
// check-in (inclusive) and this date (exclusive) available — the guest's
// stay nights must all have inventory; only the leaving morning can be sold.
function isCheckoutEligible(dateStr) {
  if (!state.checkIn || !state.pickingCheckout) return false;
  if (dateStr <= state.checkIn) return false;
  var cur = new Date(state.checkIn + 'T00:00:00');
  var end = new Date(dateStr + 'T00:00:00');
  while (cur < end) {
    var y = cur.getFullYear();
    var m = String(cur.getMonth() + 1).padStart(2, '0');
    var d = String(cur.getDate()).padStart(2, '0');
    var key = y + '-' + m + '-' + d;
    if (state.calendarAvailability[key] === false) return false;
    cur.setDate(cur.getDate() + 1);
  }
  return true;
}

function renderMonth(year, month) {
  var months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  var dows = ['Mo','Tu','We','Th','Fr','Sa','Su'];
  var today = (state.config && state.config.today) || new Date().toISOString().slice(0,10);

  var h = '<div class="cal-month">';

  // Month header with nav
  h += '<div class="cal-month-header">';
  if (month === state.calendarMonth && year === state.calendarYear) {
    h += '<button class="cal-nav" id="cal-prev" aria-label="Previous month">&lsaquo;</button>';
  } else {
    h += '<div></div>';
  }
  h += '<div class="cal-month-title">' + months[month] + ' ' + year + '</div>';
  if (month !== state.calendarMonth || year !== state.calendarYear) {
    h += '<button class="cal-nav" id="cal-next" aria-label="Next month">&rsaquo;</button>';
  } else {
    h += '<div></div>';
  }
  h += '</div>';

  // DOW headers
  h += '<div class="cal-grid">';
  dows.forEach(function(d) { h += '<div class="cal-dow">' + d + '</div>'; });

  // First day of month (Monday = 0)
  var firstDate = new Date(year, month, 1);
  var startDow = (firstDate.getDay() + 6) % 7; // 0=Mon
  var daysInMonth = new Date(year, month + 1, 0).getDate();

  // Empty cells before first day
  for (var e = 0; e < startDow; e++) {
    h += '<div class="cal-day empty"><div class="day-inner"></div></div>';
  }

  // Day cells
  for (var d = 1; d <= daysInMonth; d++) {
    var dateStr = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    var isPast = dateStr < today;
    var isStart = state.checkIn === dateStr;
    var isEnd = state.checkOut === dateStr;
    var inRange = state.checkIn && state.checkOut && dateStr > state.checkIn && dateStr < state.checkOut;
    // Sold-out: backend reports every room as unavailable for this NIGHT.
    // A sold-out night blocks check-in but NOT checkout: hotel convention is
    // the checkout day doesn't need inventory (guest leaves in the morning).
    // So a sold-out date can still be picked as checkout when:
    //   - check-in is set + checkout is not yet picked
    //   - date is strictly after check-in
    //   - every NIGHT between check-in (inclusive) and this date (exclusive) is available
    var soldOut = state.calendarAvailability[dateStr] === false && !isPast;
    var checkoutEligible = soldOut && isCheckoutEligible(dateStr);

    var cls = 'cal-day';
    if (isPast) cls += ' disabled';
    if (soldOut) cls += ' sold-out';
    if (checkoutEligible) cls += ' checkout-eligible';
    if (isStart) cls += ' range-start';
    if (isEnd) cls += ' range-end';
    if (inRange) cls += ' in-range';

    var dayTitle = soldOut ? (checkoutEligible ? 'Fully booked — can be used as checkout' : 'Fully booked') : '';
    h += '<button type="button" class="' + cls + '" data-date="' + dateStr + '" aria-label="' + esc(formatDate(dateStr) + (dayTitle ? ', ' + dayTitle : '')) + '" aria-pressed="' + (isStart || isEnd ? 'true' : 'false') + '"' + (isPast || (soldOut && !checkoutEligible) ? ' disabled' : '') + (dayTitle ? ' title="' + dayTitle + '"' : '') + '>';
    h += '<div class="day-inner">';
    h += '<span class="day-num">' + d + '</span>';

    // Price under date — hidden for sold-out + past days
    var price = state.calendarPrices[dateStr];
    if (price && !isPast && !soldOut) {
      var cheapest = getCheapestPrice();
      var isCheap = cheapest > 0 && price <= cheapest * 1.1;
      h += '<span class="day-price' + (isCheap ? ' cheap' : '') + '">' + formatCompactPrice(price) + '</span>';
    }

    h += '</div></button>';
  }

  h += '</div></div>';
  return h;
}

/* --- Step 2: Rooms --- */
function renderRooms() {
  var n = nights();
  var h = '<div class="page-layout">';
  h += '<div>';  // left column
  h += '<div style="margin-bottom:20px">';
  h += '<h2 style="font-family:var(--font-display);font-size:1.8rem;font-weight:600;margin-bottom:4px">Available Rooms</h2>';
  h += '<p style="font-size:13px;color:var(--text-secondary)">' + formatDate(state.checkIn) + ' &mdash; ' + formatDate(state.checkOut) + ' &middot; ' + n + ' night' + (n > 1 ? 's' : '') + ' &middot; ' + state.adults + ' adult' + (state.adults > 1 ? 's' : '') + (state.children ? ', ' + state.children + ' child' + (state.children > 1 ? 'ren' : '') : '') + '</p>';
  h += '</div>';

  if (state.available.length === 0 && (!state.combinations || state.combinations.length === 0)) {
    h += '<div class="card" style="text-align:center;padding:48px 20px;color:var(--text-secondary)">';
    h += '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-bottom:16px;opacity:.4"><circle cx="12" cy="12" r="10"/><path d="M8 15s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>';
    h += '<p style="font-size:15px;font-weight:600">No rooms available</p>';
    h += '<p style="font-size:13px;margin-top:6px">Try different dates or fewer guests</p></div>';
  } else if (state.available.length === 0 && state.combinations && state.combinations.length > 0) {
    // No single room fits, but combinations available.
    h += '<div style="margin-bottom:16px;padding:14px 16px;background:linear-gradient(135deg,rgba(59,130,246,.08),rgba(168,85,247,.08));border:1px solid rgba(99,102,241,.2);border-radius:12px">';
    h += '<p style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:4px">🏠 Combination packages</p>';
    h += '<p style="font-size:12px;color:var(--text-secondary)">No single room fits ' + (state.adults + (state.children||0)) + ' guests, but you can book multiple rooms together:</p>';
    h += '</div>';
    state.combinations.forEach(function(combo, ci) {
      var sel = state.selectedCombo && state.selectedCombo._idx === ci;
      h += '<div class="room-card' + (sel ? ' selected' : '') + '" data-combo="' + ci + '" style="border-left:3px solid #6366f1">';
      h += '<div class="room-body">';
      h += '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">';
      h += '<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#818cf8;background:rgba(99,102,241,.12);padding:2px 8px;border-radius:4px">Package ' + (ci + 1) + '</span>';
      h += '<span style="font-size:11px;color:var(--text-secondary)">' + combo.rooms.length + ' rooms &middot; ' + combo.total_guests + ' guests</span>';
      h += '</div>';
      combo.rooms.forEach(function(r, ri) {
        if (ri > 0) h += '<div style="font-size:11px;color:var(--text-secondary);text-align:center;padding:2px 0">+</div>';
        h += '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:rgba(0,0,0,.02);border-radius:8px;border:1px solid rgba(0,0,0,.06)">';
        h += '<div>';
        h += '<div style="font-size:14px;font-weight:600;color:var(--text-primary)">' + esc(r.name) + '</div>';
        h += '<div style="font-size:12px;color:var(--text-secondary)">Max ' + r.max_guests + ' guests</div>';
        h += '</div>';
        h += '<div style="text-align:right">';
        h += '<div style="font-size:14px;font-weight:700;color:var(--accent)">' + formatCurrency(r.price_per_night) + '<span style="font-size:11px;font-weight:400;color:var(--text-secondary)"> /night</span></div>';
        h += '<div style="font-size:11px;color:var(--text-secondary)">' + formatCurrency(r.total_price) + ' total</div>';
        h += '</div></div>';
      });
      h += '<div class="room-footer" style="margin-top:12px">';
      h += '<div class="room-pricing">';
      h += '<span class="room-price">' + formatCurrency(combo.price_per_night) + '</span>';
      h += '<span class="room-price-unit">/ night total</span>';
      h += '<span class="room-total">&middot; ' + formatCurrency(combo.total_price) + ' total</span>';
      h += '</div>';
      h += '<button class="room-select-btn">' + (sel ? svgCheck() + ' Selected' : 'Choose this package') + '</button>';
      h += '</div>';
      h += '</div></div>';
    });
  } else {
    state.available.forEach(function(u) {
      var sel = state.selectedUnit && state.selectedUnit.id === u.id;
      var img = getRoomImage(u);
      // Use API-provided tags/amenities from admin, fallback to derived
      var tags = (u.tags && u.tags.length) ? u.tags : getRoomTags(u);
      var apiAmenities = (u.amenities && u.amenities.length) ? u.amenities.map(function(a) {
        var label = a.charAt(0).toUpperCase() + a.slice(1).replace(/_/g, ' ');
        return {icon: a, label: label};
      }) : null;
      var amenities = apiAmenities || getRoomAmenities(u);

      h += '<div class="room-card' + (sel ? ' selected' : '') + '" data-unit="' + esc(u.id) + '">';
      // Hero image / carousel
      var imgs = getRoomImages(u);
      h += '<div class="room-hero" data-cur="0">';
      h += '<div class="room-hero-track">';
      imgs.forEach(function(src) {
        h += '<img class="room-hero-slide" src="' + esc(src) + '" alt="' + esc(u.name) + '" loading="lazy">';
      });
      h += '</div>';
      if (imgs.length > 1) {
        h += '<button type="button" class="room-hero-nav prev" data-nav="prev" aria-label="Previous photo">&#8249;</button>';
        h += '<button type="button" class="room-hero-nav next" data-nav="next" aria-label="Next photo">&#8250;</button>';
      }
      if (tags.length) {
        h += '<div class="room-tags">';
        tags.forEach(function(t) { h += '<span class="room-tag">' + esc(t) + '</span>'; });
        h += '</div>';
      }
      h += '</div>';
      // Body
      h += '<div class="room-body">';
      h += '<div class="room-name">' + esc(u.name) + '</div>';
      // Specs
      h += '<div class="room-specs">';
      h += '<span class="room-spec"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/></svg> Max ' + (u.max_guests || '--') + ' guests</span>';
      if (u.bed_type) h += '<span class="room-spec">&middot; ' + esc(u.bed_type) + '</span>';
      if (u.size) h += '<span class="room-spec">&middot; ' + esc(u.size) + '</span>';
      h += '</div>';
      if (u.description) h += '<div class="room-desc">' + esc(u.description) + '</div>';
      // Amenities
      if (amenities.length) {
        h += '<div class="room-amenities">';
        amenities.forEach(function(a) {
          h += '<span class="room-amenity">' + svgAmenity(a.icon) + ' ' + a.label + '</span>';
        });
        h += '</div>';
      }
      // Footer with price + button
      h += '<div class="room-footer">';
      h += '<div class="room-pricing">';
      h += '<span class="room-price">' + formatCurrency(u.price_per_night) + '</span>';
      h += '<span class="room-price-unit">/ night</span>';
      h += '<span class="room-total">&middot; ' + formatCurrency(u.price_per_night * n) + ' total</span>';
      h += '</div>';
      h += '<button class="room-select-btn">' + (sel ? svgCheck() + ' Selected' : 'Choose this room') + '</button>';
      h += '</div>';
      h += '</div></div>';
    });
  }

  h += '<div class="btn-row">';
  h += '<button class="btn btn-outline" id="w-back1">' + svgArrowLeft() + ' Back</button>';
  if (state.available.length > 0 || (state.combinations && state.combinations.length > 0)) {
    var hasSelection = state.selectedUnit || state.selectedCombo;
    h += '<button class="btn btn-primary" id="w-next2"' + (hasSelection ? '' : ' disabled') + '>Continue ' + svgArrowRight() + '</button>';
  }
  h += '</div>';
  h += '</div>';  // end left column

  // Right sidebar — summary
  h += renderSummary();
  h += '</div>';  // end page-layout
  return h;
}

/* --- Sticky Summary Sidebar --- */
function renderSummary() {
  var n = nights();
  var q = state.quote || {};
  var h = '<div class="summary-sidebar">';

  // Hero image if room selected
  if (state.selectedUnit) {
    var img = getRoomImage(state.selectedUnit);
    h += '<div class="summary-hero">';
    h += '<img src="' + esc(img) + '" alt="' + esc(state.selectedUnit.name) + '">';
    h += '<div class="summary-hero-overlay"></div>';
    h += '<div class="summary-hero-title">' + esc(state.selectedUnit.name) + '</div>';
    h += '</div>';
  }

  h += '<div class="summary-card" style="' + (state.selectedUnit ? 'border-radius:0 0 var(--radius) var(--radius)' : '') + '">';
  h += '<h3>' + svgClipboard() + ' Your Stay Summary</h3>';

  // Dates with icons
  h += '<div class="summary-line"><span>' + svgCalendarSmall() + ' Check-in</span><span>' + formatDate(state.checkIn) + '</span></div>';
  h += '<div class="summary-line"><span>' + svgCalendarSmall() + ' Check-out</span><span>' + formatDate(state.checkOut) + '</span></div>';
  h += '<div class="summary-line"><span>' + svgMoon() + ' Duration</span><span>' + n + ' night' + (n > 1 ? 's' : '') + '</span></div>';
  h += '<div class="summary-line"><span>' + svgUsers() + ' Guests</span><span>' + state.adults + ' adult' + (state.adults > 1 ? 's' : '') + (state.children ? ', ' + state.children + ' child' + (state.children > 1 ? 'ren' : '') : '') + '</span></div>';

  if (state.selectedUnit) {
    h += '<div style="margin:12px 0;padding-top:12px;border-top:1px solid var(--border)">';
    h += '<div class="summary-line"><span>' + svgBed() + ' ' + esc(state.selectedUnit.name) + '</span><span>' + formatCurrency(q.room_total != null ? q.room_total : (state.selectedUnit.total_price != null ? state.selectedUnit.total_price : state.selectedUnit.price_per_night * n)) + '</span></div>';
    h += '</div>';
  }

  if (state.selectedCombo) {
    (q.rooms || state.selectedCombo.rooms || []).forEach(function(room) {
      h += '<div class="summary-line"><span>' + svgBed() + ' ' + esc(room.name || room.unit_name) + '</span><span>' + formatCurrency(room.room_total != null ? room.room_total : (room.total_price != null ? room.total_price : room.price)) + '</span></div>';
    });
  }

  if (q.extras && q.extras.length) {
    q.extras.forEach(function(ex) {
      h += '<div class="summary-line"><span>' + svgStar() + ' ' + esc(ex.name) + '</span><span>' + formatCurrency(ex.line_total) + '</span></div>';
    });
  }

  // Extras from selection (before quote)
  if (!q.extras && state.config && state.config.extras) {
    var selExtras = state.config.extras.filter(function(ex) { return state.selectedExtras[ex.id]; });
    if (selExtras.length) {
      selExtras.forEach(function(ex) {
        h += '<div class="summary-line"><span>' + svgStar() + ' ' + esc(ex.name) + '</span><span>' + formatCurrency(extraEstimate(ex, n)) + '</span></div>';
      });
    }
  }

  var quoted = typeof q.gross_total === 'number';
  if (quoted && q.discount > 0) h += '<div class="summary-line"><span>' + esc(q.discount_label || 'Stay discount') + '</span><span>−' + formatCurrency(q.discount) + '</span></div>';
  var total = quoted ? q.gross_total : (state.selectedCombo ? state.selectedCombo.total_price : (state.selectedUnit ? (state.selectedUnit.total_price != null ? state.selectedUnit.total_price : state.selectedUnit.price_per_night * n) : 0));
  if (!quoted && state.config && state.config.extras) {
    state.config.extras.forEach(function(ex) { if (state.selectedExtras[ex.id]) total += extraEstimate(ex, n); });
  }
  if (quoted || total > 0) {
    h += '<div class="summary-total"><span>' + (quoted ? 'Total' : 'Estimated total') + '</span><span>' + formatCurrency(total) + '</span></div>';
  }

  // Continue button in summary
  if (state.step === 2 && (state.selectedUnit || state.selectedCombo)) {
    h += '<button class="btn btn-primary" id="w-summary-next" style="margin-top:16px">Continue ' + svgArrowRight() + '</button>';
  } else if (state.step === 3) {
    h += '<button class="btn btn-primary" id="w-summary-quote" style="margin-top:16px"' + (state.quoteLoading ? ' disabled' : '') + '>';
    h += state.quoteLoading ? spinner() + ' Calculating...' : 'Review Booking ' + svgArrowRight();
    h += '</button>';
  } else if (state.step === 4) {
    if (state.paymentEnabled) {
      h += '<button class="btn btn-primary" id="w-summary-payment" style="margin-top:16px"' + (state.paymentProcessing ? ' disabled' : '') + '>Continue to Payment ' + svgArrowRight() + '</button>';
    } else {
      h += '<button class="btn btn-primary" id="w-summary-confirm" style="margin-top:16px"' + (state.confirming ? ' disabled' : '') + '>';
      h += state.confirming ? spinner() + ' Confirming...' : svgLock() + ' Confirm Booking';
      h += '</button>';
    }
  } else if (state.step === 5 && state.paymentEnabled) {
    if (state.paymentRecovery === 'released') {
      h += '<button class="btn btn-primary" id="w-summary-review" style="margin-top:16px">Review availability</button>';
    } else if (state.paymentRecovery !== 'refund_requested' && state.paymentRecovery !== 'contact_venue') {
      h += '<button class="btn btn-primary" id="w-summary-confirm" style="margin-top:16px"' + (state.confirming || state.paymentProcessing || (!state.paymentAuthorized && !state.paymentUncertain && !state.stripeReady) ? ' disabled' : '') + '>';
      h += state.confirming || state.paymentProcessing ? spinner() + ' Checking...' : state.confirmationPending ? 'Check booking status' : state.paymentAuthorized ? 'Retry booking confirmation' : state.paymentUncertain ? 'Check payment status' : svgLock() + ' Pay & Confirm';
      h += '</button>';
    }
  }

  h += '</div></div>';
  return h;
}

/* --- Step 3: Extras --- */
function extraEstimate(ex, nightsCount) {
  var type = ex.price_type || ex.type || 'per_stay';
  var guests = Number(state.adults || 0) + Number(state.children || 0);
  var units = type === 'per_night' ? nightsCount : (type === 'per_person' || type === 'per_guest' ? guests : (type === 'per_person_night' || type === 'per_person_per_night' ? guests * nightsCount : 1));
  return Math.round(Number(ex.price || 0) * units * 100) / 100;
}

function renderExtras() {
  var allExtras = (state.config && state.config.extras) || [];
  // Filter out extras whose preparation lead time can't be met before
  // check-in. The hotel sets `lead_time_hours` per extra in admin; here
  // we hide anything that needs more notice than the chosen check-in
  // date allows. Server-side validation in /quote and /confirm refuses
  // the same set so a manipulated client can't sneak through.
  var extras = allExtras;
  if (state.checkIn) {
    var checkInTs = new Date(state.checkIn + 'T00:00:00').getTime();
    var hoursUntilCheckIn = Math.max(0, Math.floor((checkInTs - Date.now()) / 3600000));
    extras = allExtras.filter(function (ex) {
      var lead = parseInt(ex.lead_time_hours || 0, 10) || 0;
      return lead === 0 || hoursUntilCheckIn >= lead;
    });
    // Drop any selected extras that just got filtered out — keeps the
    // summary in sync with what's renderable.
    Object.keys(state.selectedExtras).forEach(function (id) {
      if (!extras.some(function (e) { return String(e.id) === String(id); })) {
        delete state.selectedExtras[id];
      }
    });
  }
  var h = '<div class="page-layout">';
  h += '<div>';
  h += '<div class="card">';
  /* Phase 9 — extras title per industry ("Enhance Your Visit" for
     beauty/restaurant; "Additional Services" for medical). */
  h += '<div class="card-title">' + esc(VOCAB.extras_title) + '</div>';
  h += '<div class="card-sub">Add optional extras to make your visit even better</div>';
  if (state.error) h += errorHtml(state.error);
  if ((state.config || {}).promotions_enabled) h += field('Promo code (accommodation only)', '<input type="text" id="w-promo" maxlength="32" value="' + esc(state.promo) + '" placeholder="Enter or remove code">');

  if (extras.length === 0) {
    var note = allExtras.length > 0
      ? 'No extras available — your check-in is too soon to prepare them. Pick a later date to see add-ons.'
      : 'No extras available for this booking.';
    h += '<div style="text-align:center;padding:24px;color:var(--text-secondary);font-size:14px">' + note + '</div>';
  } else {
    extras.forEach(function(ex) {
      var checked = !!state.selectedExtras[ex.id];
      h += '<div class="extra-card' + (checked ? ' checked' : '') + '" data-extra-card="' + esc(ex.id) + '">';
      var exImg = resolveStorageImage(ex.image);
      if (exImg) {
        h += '<div class="extra-hero"><img src="' + esc(exImg) + '" alt="' + esc(ex.name) + '" onerror="this.parentNode.style.display=\'none\'"></div>';
      }
      h += '<div class="extra-body">';
      h += '<div class="extra-check">' + (checked ? svgCheck('#fff') : '') + '</div>';
      h += '<div class="extra-info"><div class="extra-name">' + esc(ex.name) + '</div>';
      if (ex.description) h += '<div class="extra-desc">' + esc(ex.description) + '</div>';
      h += '</div>';
      h += '<div class="extra-price">' + formatCurrency(extraEstimate(ex, nights())) + '<small class="extra-rate">' + formatCurrency(ex.price) + ' ' + esc(extraRateLabel(ex.price_type || ex.type)) + '</small></div>';
      h += '</div>';
      h += '</div>';
    });
  }

  h += '<div class="btn-row">';
  h += '<button class="btn btn-outline" id="w-back2">' + svgArrowLeft() + ' Back</button>';
  h += '<button class="btn btn-primary" id="w-next3"' + (state.quoteLoading ? ' disabled' : '') + '>';
  h += state.quoteLoading ? spinner() + ' Calculating...' : 'Review Booking ' + svgArrowRight();
  h += '</button></div></div>';
  h += '</div>';
  h += renderSummary();
  h += '</div>';
  return h;
}

/* --- Step 4: Details --- */
function renderDetails() {
  var h = '';
  if (state.error) h += errorHtml(state.error);
  h += quoteExpiryHtml();

  h += '<div class="page-layout">';

  // Guest form
  /* Phase 9 — "Guest Details" → "Client Details" / "Patient Details"
     / "Diner Details" per industry. */
  h += '<div class="card"><div class="card-title">' + esc(VOCAB.details_title) + '</div>';
  h += '<div class="card-sub">Fill in your information to complete the reservation</div>';
  h += '<div class="row">';
  h += field('First Name *', '<input required maxlength="100" id="w-fname" value="' + esc(state.firstName) + '" placeholder="John" autocomplete="given-name" autocapitalize="words" spellcheck="false">');
  h += field('Last Name *', '<input required maxlength="100" id="w-lname" value="' + esc(state.lastName) + '" placeholder="Doe" autocomplete="family-name" autocapitalize="words" spellcheck="false">');
  h += '</div>';
  h += field('Email Address *', '<input required maxlength="254" type="email" id="w-email" value="' + esc(state.email) + '" placeholder="john@example.com" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false">');
  h += field('Phone Number', '<input maxlength="40" type="tel" id="w-phone" value="' + esc(state.phone) + '" placeholder="+1 234 567 890" autocomplete="tel" inputmode="tel">');
  h += field('Special Requests', '<textarea maxlength="2000" id="w-requests" placeholder="Any special requirements...">' + esc(state.requests) + '</textarea>');
  h += '<div class="btn-row">';
  h += '<button class="btn btn-outline" id="w-back3">' + svgArrowLeft() + ' Back</button>';

  if (state.paymentEnabled) {
    // When payment is enabled, this step just collects details — payment is next
    h += '<button class="btn btn-primary" id="w-to-payment"' + (state.paymentProcessing ? ' disabled' : '') + '>Continue to Payment ' + svgArrowRight() + '</button>';
  } else {
    h += '<button class="btn btn-primary" id="w-confirm"' + (state.confirming ? ' disabled' : '') + '>';
    h += state.confirming ? spinner() + ' Confirming...' : svgLock() + ' Confirm Booking';
    h += '</button>';
  }
  h += '</div></div>';

  // Summary sidebar with hero
  h += renderSummary();

  h += '</div>'; // page-layout
  return h;
}

/* --- Step 5: Payment (Stripe) --- */
function renderPayment() {
  var q = state.quote || {};
  var h = '';
  if (state.error) h += errorHtml(state.error);
  if (state.paymentError) h += errorHtml(state.paymentError);
  if (state.paymentRecovery === 'released' || state.paymentRecovery === 'refund_requested' || state.paymentRecovery === 'contact_venue') {
    var released = state.paymentRecovery === 'released';
    var review = state.paymentRecovery === 'contact_venue';
    h += '<div class="page-layout"><div class="card"><h2 class="card-title">' + (review ? 'Check with the venue' : 'Booking not confirmed') + '</h2>';
    h += '<p class="booking-status" role="status">' + (released ? 'The card authorisation was cancelled. Your bank may take time to remove the pending hold.' : review ? 'The earlier payment or reservation still needs venue review. Do not make another payment.' : 'A refund has been requested for this payment. Contact the venue before making another payment.') + '</p>';
    h += '<p>Payment reference: <strong>' + esc(state.paymentIntentId) + '</strong></p>';
    h += '<p class="card-sub">' + (released ? 'Review availability to get a fresh quote before trying again.' : 'Keep this reference so the venue can check the reservation and refund with you.') + '</p>';
    if (released) h += '<div class="btn-row"><button class="btn btn-primary" id="w-review-after-release">Review availability ' + svgArrowRight() + '</button></div>';
    return h + '</div>' + (state.quote ? renderSummary() : '') + '</div>';
  }
  if (!state.paymentAuthorized && !state.paymentUncertain) h += quoteExpiryHtml();
  if (state.paymentAuthorized || state.paymentUncertain) {
    h += '<div class="page-layout"><div class="card"><h2 class="card-title">Complete your booking</h2>';
    h += '<p class="booking-status" role="status">' + (state.confirmationPending ? 'Your booking is not yet confirmed. Your payment status still needs to be checked.' : state.paymentAuthorized ? 'Your card payment has been secured. We are checking the reservation.' : 'We are checking the outcome of your payment with the bank.') + ' Do not submit another payment.</p>';
    h += '<p>Payment reference: <strong>' + esc(state.paymentIntentId) + '</strong></p>';
    h += '<p class="card-sub">If confirmation still fails, contact the venue with this reference. A payment alone does not confirm a reservation.</p>';
    h += '<div class="btn-row"><button class="btn btn-primary" id="' + (state.paymentAuthorized ? 'w-retry-confirm' : 'w-retry-payment') + '"' + (state.confirming || state.paymentProcessing ? ' disabled' : '') + '>' + (state.confirming || state.paymentProcessing ? spinner() + ' Checking...' : state.confirmationPending && state.paymentAuthorized ? 'Check booking status' : state.paymentAuthorized ? 'Retry booking confirmation' : 'Check payment status') + '</button></div></div>';
    return h + renderSummary() + '</div>';
  }

  h += '<div class="page-layout">';
  h += '<div>';

  h += '<div class="card">';
  h += '<div class="card-title">' + svgLock() + ' Secure Payment</div>';
  h += '<div class="card-sub">Enter your card details below. Your payment is secured by Stripe.</div>';

  // Amount summary
  h += '<div style="background:var(--primary-light);border:1px solid color-mix(in srgb, var(--primary) 20%, transparent);border-radius:12px;padding:16px 20px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center">';
  h += '<span style="font-size:14px;font-weight:600;color:var(--text)">Total Amount</span>';
  h += '<span style="font-size:22px;font-weight:700;color:var(--primary)">' + formatCurrency(q.gross_total || 0) + '</span>';
  h += '</div>';

  // Stripe card element mount point
  h += '<div class="field"><label>Card Details</label>';
  h += '<div id="stripe-card-element" style="padding:12px 14px;background:var(--surface);border:1px solid var(--border);border-radius:8px;min-height:44px;transition:border-color .2s"></div>';
  h += '<div id="stripe-card-errors" style="color:var(--error);font-size:12px;margin-top:6px"></div>';
  if (state.paymentError && !state.stripeReady) h += '<button class="btn btn-outline" id="w-retry-payment">Check payment / reload card form</button>';
  h += '</div>';

  // Security badges
  h += '<div style="display:flex;align-items:center;gap:8px;margin:16px 0;font-size:11px;color:var(--text-secondary)">';
  h += svgLock() + ' <span>256-bit SSL encryption</span>';
  h += '<span style="margin:0 4px">&middot;</span>';
  h += '<span>Powered by <strong>Stripe</strong></span>';
  h += '</div>';

  h += '<div class="btn-row">';
  h += '<button class="btn btn-outline" id="w-back4">' + svgArrowLeft() + ' Back</button>';
  // Pay disabled until Stripe Element emits `ready` — kills the
  // "Processing…" hang when the card form hasn't finished loading.
  var payDisabled = state.paymentProcessing || !state.stripeReady;
  h += '<button class="btn btn-primary" id="w-pay"' + (payDisabled ? ' disabled' : '') + '>';
  if (state.paymentProcessing) {
    h += spinner() + ' Processing...';
  } else if (!state.stripeReady) {
    h += spinner() + ' Loading card form...';
  } else {
    h += svgLock() + ' Pay & Confirm';
  }
  h += '</button></div>';
  h += '</div>';

  h += '</div>';

  // Summary sidebar
  h += renderSummary();
  h += '</div>';
  return h;
}

/* --- Success Step --- */
function renderSuccess() {
  var c = state.confirmation || {};
  var h = '<div class="card">';
  h += renderConfetti();
  h += '<div class="success-wrap">';
  h += '<div class="success-icon">' + svgCheckLg() + '</div>';
  h += '<h2>Booking Confirmed!</h2>';
  var msg = 'Thank you for your reservation.';
  if (state.paymentEnabled) msg += ' Your card payment is secured.';
  msg += ' Confirmation details will be sent to <strong>' + esc(state.email) + '</strong>. Please keep your booking reference.';
  if (c.payment_capture_pending) msg += ' Your card is authorised; the venue will complete collection shortly.';
  h += '<p>' + msg + '</p>';
  if (c.booking_reference) h += '<div class="success-ref">' + esc(c.booking_reference) + '</div>';
  else if (c.reference) h += '<div class="success-ref">' + esc(c.reference) + '</div>';
  if (c.unit_name || c.check_in || c.check_out || typeof c.gross_total === 'number') {
    h += '<div class="booking-status" style="max-width:420px;margin:20px auto;text-align:left">';
    if (c.unit_name) h += '<strong>' + esc(c.unit_name) + '</strong>';
    if (c.check_in && c.check_out) h += '<p>' + formatDate(c.check_in) + ' → ' + formatDate(c.check_out) + '</p>';
    if (typeof c.gross_total === 'number') h += '<div class="summary-total"><span>Booking total</span><span>' + formatCurrency(c.gross_total) + '</span></div>';
    h += '</div>';
  }
  if (c.booking_reference || c.reference) h += '<button class="btn btn-outline" id="w-copy-reference" style="max-width:220px;margin:12px auto">Copy booking reference</button><span id="w-copy-status" role="status" class="card-sub"></span>';

  // Price breakdown — Smoobu's per-line items including any length-of-
  // stay discount the host has configured. Only renders when the
  // confirm response carried items (Smoobu-tracked booking that
  // returned price-elements). Discount lines paint in green so the
  // saved amount is the first thing the guest sees on the page.
  if (Array.isArray(c.price_breakdown) && c.price_breakdown.length > 0) {
    h += '<div class="success-breakdown" style="max-width:420px;margin:24px auto 0;text-align:left;background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden">';
    h += '<div style="padding:10px 14px;border-bottom:1px solid var(--border);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text-secondary)">Price breakdown</div>';
    for (var i = 0; i < c.price_breakdown.length; i++) {
      var line = c.price_breakdown[i] || {};
      var amt = (Number(line.amount) || 0) * (Number(line.quantity) || 1);
      var typ = String(line.element_type || '').toLowerCase();
      var isDisc = typ.indexOf('discount') !== -1 || amt < 0;
      var name = line.name || (line.element_type || 'Item');
      var qty = Number(line.quantity) || 1;
      h += '<div style="display:flex;align-items:center;gap:8px;padding:8px 14px;font-size:13px;border-top:1px solid rgba(255,255,255,.04)">';
      h += '<span style="flex:1;color:var(--text)">' + esc(name);
      if (qty > 1) h += '<span style="color:var(--text-secondary);margin-left:6px">×' + qty + '</span>';
      h += '</span>';
      h += '<span style="font-family:ui-monospace,monospace;font-weight:600;color:' + (isDisc ? '#10b981' : 'var(--text)') + '">';
      h += (amt < 0 ? '−' : '') + formatCurrency(Math.abs(amt));
      h += '</span>';
      h += '</div>';
    }
    h += '</div>';
  }

  h += '<div style="margin-top:24px"><button class="btn btn-outline" id="w-new" style="max-width:220px;margin:0 auto">Make Another Booking</button></div>';
  h += '</div></div>';
  return h;
}

/* --- Confetti --- */
function renderConfetti() {
  var colors = ['var(--primary)', '#f59e0b', '#ef4444', '#3b82f6', '#8b5cf6', '#10b981'];
  var h = '<div class="confetti-container">';
  for (var i = 0; i < 18; i++) {
    var left = Math.random() * 100;
    var delay = Math.random() * 0.6;
    var c = colors[i % colors.length];
    h += '<div class="confetti-piece" style="left:' + left + '%;background:' + c + ';animation-delay:' + delay.toFixed(2) + 's;top:-10px"></div>';
  }
  h += '</div>';
  return h;
}

/* --- Event binding --- */
function bindEvents() {
  on('w-search', 'click', doSearch);
  on('w-back1', 'click', function() { state.step = 1; state.error = null; render(); });
  on('w-back2', 'click', function() { if (!state.paymentProcessing && !state.confirming) { state.step = 2; render(); } });
  on('w-back3', 'click', function() { if (!state.paymentProcessing && !state.confirming) { state.step = 3; render(); } });
  on('w-back4', 'click', function() {
    if (state.paymentProcessing || state.paymentAuthorized || state.paymentUncertain || state.confirming) return;
    unmountStripeElement();
    // Clear cached PaymentIntent state so re-entering the payment
    // step always goes through the cache-check / status-verify path
    // against the freshest hold + amount. Prevents the OLD PI from
    // floating in memory if the user changes extras and re-quotes.
    state.paymentIntentClientSecret = null;
    state.paymentIntentId = null;
    state.paymentError = null;
    forgetPayment();
    state.step = 4;
    render();
  });
  on('w-next2', 'click', doSelectUnit);
  on('w-next3', 'click', doQuote);
  on('w-confirm', 'click', doConfirm);
  on('w-to-payment', 'click', doGoToPayment);
  on('w-summary-payment', 'click', doGoToPayment);
  on('w-retry-confirm', 'click', function() { if (!state.confirming) submitBooking(); });
  on('w-retry-payment', 'click', doGoToPayment);
  on('w-review-after-release', 'click', reviewAfterRelease);
  on('w-summary-review', 'click', reviewAfterRelease);
  on('w-copy-reference', 'click', function() {
    var reference = state.confirmation.booking_reference || state.confirmation.reference;
    var status = document.getElementById('w-copy-status');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(reference).then(function() { if (status) status.textContent = 'Reference copied'; }).catch(function() { if (status) status.textContent = 'Please select and copy the reference above.'; });
    else if (status) status.textContent = 'Please select and copy the reference above.';
  });
  on('w-refresh-quote', 'click', function() {
    if (state.paymentProcessing || state.paymentAuthorized || state.paymentUncertain || state.confirming) return;
    forgetPayment(); unmountStripeElement(); state.quote = null; state.paymentIntentId = null;
    state.paymentIntentClientSecret = null; state.paymentError = null; state.error = null; state.step = 3; render();
  });
  on('w-pay', 'click', doPayAndConfirm);
  // Summary sidebar buttons
  on('w-summary-next', 'click', doSelectUnit);
  on('w-summary-quote', 'click', doQuote);
  on('w-summary-confirm', 'click', state.paymentEnabled ? doPayAndConfirm : doConfirm);
  on('w-new', 'click', function() {
    forgetPayment(); unmountStripeElement();
    state.step = 1; state.selectedUnit = null; state.selectedExtras = {};
    state.selectedCombo = null; state.promo = ''; state.paymentAuthorized = false; state.paymentUncertain = false; state.confirmationPending = false; state.paymentRecovery = null; state.paymentAttempted = false;
    state.quote = null; state.confirmation = null; state.error = null;
    state.paymentError = null; state.paymentIntentClientSecret = null; state.paymentIntentId = null;
    state.requests = '';
    render();
  });

  // Room cards
  var rooms = document.querySelectorAll('.room-card[data-unit]');
  for (var i = 0; i < rooms.length; i++) {
    (function(el) {
      el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0');
      el.setAttribute('aria-pressed', state.selectedUnit && String(state.selectedUnit.id) === el.getAttribute('data-unit') ? 'true' : 'false');
      el.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
      el.addEventListener('click', function() {
        var uid = el.getAttribute('data-unit');
        state.selectedUnit = state.available.find(function(u) { return String(u.id) === uid; }) || null;
        state.selectedCombo = null;
        render();
      });
    })(rooms[i]);
  }

  // Room photo carousel arrows — slide without selecting the room or re-rendering.
  var navBtns = document.querySelectorAll('.room-hero-nav');
  for (var ni = 0; ni < navBtns.length; ni++) {
    (function(btn) {
      btn.addEventListener('click', function(ev) {
        ev.stopPropagation();
        var hero = btn.closest('.room-hero');
        if (!hero) return;
        var track = hero.querySelector('.room-hero-track');
        var slides = hero.querySelectorAll('.room-hero-slide');
        var count = slides.length;
        if (count < 2) return;
        var cur = parseInt(hero.getAttribute('data-cur') || '0', 10);
        cur = btn.getAttribute('data-nav') === 'next'
          ? (cur + 1) % count
          : (cur - 1 + count) % count;
        hero.setAttribute('data-cur', String(cur));
        track.style.transform = 'translateX(-' + (cur * 100) + '%)';
      });
    })(navBtns[ni]);
  }

  // Combo package cards
  var combos = document.querySelectorAll('.room-card[data-combo]');
  for (var ci = 0; ci < combos.length; ci++) {
    (function(el) {
      el.setAttribute('role', 'button'); el.setAttribute('tabindex', '0');
      el.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
      el.addEventListener('click', function() {
        var idx = parseInt(el.getAttribute('data-combo'), 10);
        var combo = (state.combinations || [])[idx];
        if (combo) {
          combo._idx = idx;
          state.selectedCombo = combo;
          state.selectedUnit = null;
        }
        render();
      });
    })(combos[ci]);
  }

  // Extra cards
  var exCards = document.querySelectorAll('[data-extra-card]');
  for (var j = 0; j < exCards.length; j++) {
    (function(el) {
      el.setAttribute('role', 'checkbox'); el.setAttribute('tabindex', '0');
      el.setAttribute('aria-checked', state.selectedExtras[el.getAttribute('data-extra-card')] ? 'true' : 'false');
      el.addEventListener('keydown', function(e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
      el.addEventListener('click', function() {
        var eid = el.getAttribute('data-extra-card');
        if (state.selectedExtras[eid]) delete state.selectedExtras[eid];
        else state.selectedExtras[eid] = true;
        state.quote = null;
        render();
      });
    })(exCards[j]);
  }

  // Calendar triggers — render first, then load prices in background
  on('w-ci-trigger', 'click', function() {
    openCalendarMonth(state.checkIn);
    state.calendarOpen = true;
    state.pickingCheckout = false;
    render();
    loadCalendarPrices();
  });
  on('w-co-trigger', 'click', function() {
    openCalendarMonth(state.checkOut || state.checkIn);
    state.calendarOpen = true;
    state.pickingCheckout = true;
    render();
    loadCalendarPrices();
  });

  // Calendar popup events
  on('cal-close', 'click', function() { state.calendarOpen = false; render(); });
  on('cal-overlay', 'click', function(e) {
    if (e.target.id === 'cal-overlay') { state.calendarOpen = false; render(); }
  });
  bindCalendarNav();
  on('cal-apply', 'click', function() { state.calendarOpen = false; render(); });

  // Calendar day clicks
  bindCalendarDays();

  // Sync inputs
  onInput('w-adults', function(v) { state.adults = parseInt(v) || 2; });
  onInput('w-children', function(v) { state.children = parseInt(v) || 0; });
  onInput('w-promo', function(v) { state.promo = v; state.quote = null; });
  onInput('w-fname', function(v) { state.firstName = v; });
  onInput('w-lname', function(v) { state.lastName = v; });
  onInput('w-email', function(v) { state.email = v; });
  onInput('w-phone', function(v) { state.phone = v; });
  onInput('w-requests', function(v) { state.requests = v; });
}

/* --- Actions --- */
function doSearch() {
  if (state.searching || state.paymentProcessing || state.paymentAuthorized) return;
  state.error = null;
  if (!state.checkIn || !state.checkOut) { state.error = 'Please select both check-in and check-out dates.'; render(); return; }
  if (state.checkIn >= state.checkOut) { state.error = 'Check-out date must be after check-in.'; render(); return; }
  var cfg = state.config || {};
  var n = nights();
  if (cfg.min_nights && n < cfg.min_nights) { state.error = 'Minimum stay is ' + cfg.min_nights + ' nights.'; render(); return; }
  if (cfg.max_nights && n > cfg.max_nights) { state.error = 'Maximum stay is ' + cfg.max_nights + ' nights.'; render(); return; }

  state.searching = true; render();
  apiGet('availability', {
    check_in: state.checkIn,
    check_out: state.checkOut,
    adults: state.adults,
    children: state.children
  }).then(function(data) {
    if (data.error) { state.error = data.error; state.searching = false; render(); return; }
    state.available = data.available || [];
    state.combinations = data.combinations || [];
    state.selectedUnit = null;
    state.selectedCombo = null;
    state.quote = null;
    state.selectedExtras = {};
    state.step = 2;
    state.searching = false;
    render();
  }).catch(function() {
    state.error = 'Failed to check availability. Please try again.';
    state.searching = false;
    render();
  });
}

function doSelectUnit() {
  if (!state.selectedUnit && !state.selectedCombo) return;
  state.step = 3;
  render();
}

function doQuote() {
  if (state.quoteLoading || state.paymentProcessing || state.paymentAuthorized) return;
  state.quoteLoading = true; state.error = null; render();
  var extras = Object.keys(state.selectedExtras).map(function(id) { return { id: id, quantity: 1 }; });

  // Build the quote payload — single room or combo package.
  var quoteBody = {
    check_in: state.checkIn,
    check_out: state.checkOut,
    adults: state.adults,
    children: state.children,
    extras: extras.length ? extras : undefined
  };
  if (state.promo.trim()) quoteBody.promo_code = state.promo.trim();
  if (state.selectedCombo) {
    quoteBody.unit_ids = state.selectedCombo.rooms.map(function(r) { return String(r.id); });
  } else {
    quoteBody.unit_id = String(state.selectedUnit.id);
  }

  apiPost('quote', quoteBody).then(function(data) {
    state.quoteLoading = false;
    if (data.error) { state.error = data.error; render(); return; }
    state.quote = data;
    // A fully discounted stay needs no card; extras, when selected, keep payment enabled.
    state.paymentEnabled = !!(state.config && state.config.payment_enabled) && Number(data.gross_total) > 0;
    state.step = 4;
    render();
  }).catch(function() {
    state.quoteLoading = false;
    state.error = 'Failed to generate quote. Please try again.';
    render();
  });
}

function guestDetails() {
  return { first_name: state.firstName.trim(), last_name: state.lastName.trim(), email: state.email.trim(), phone: state.phone.trim() };
}
function quoteExpired() { return !!(state.quote && state.quote.expires_at && Date.parse(state.quote.expires_at) <= Date.now()); }
function quoteExpiryHtml() {
  if (!state.quote || !state.quote.expires_at) return '';
  if (quoteExpired()) return '<div class="booking-status" role="alert">Your quote expired. Review your stay to check the current price and availability.<button class="btn btn-outline" id="w-refresh-quote" style="margin-top:10px">Review stay again</button></div>';
  return '<p class="card-sub">Quote valid until ' + esc(new Date(state.quote.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) + '. Availability is checked when you confirm.</p>';
}
function validateGuest() {
  var fieldId = !state.firstName.trim() ? 'w-fname' : !state.lastName.trim() ? 'w-lname' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email.trim()) ? 'w-email' : null;
  if (!fieldId) return true;
  state.error = fieldId === 'w-email' ? 'Please enter a valid email address.' : 'Please enter your first and last name.';
  render();
  var input = document.getElementById(fieldId);
  if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  return false;
}
function pendingPaymentKey() { return 'booking-payment:' + ORG_ID; }
function rememberPayment() {
  try { sessionStorage.setItem(pendingPaymentKey(), JSON.stringify({ saved: Date.now(), quote: state.quote, unit: state.selectedUnit, combo: state.selectedCombo, extras: state.selectedExtras, guest: guestDetails(), requests: state.requests, intent: state.paymentIntentId, authorized: state.paymentAuthorized, recovery: state.paymentRecovery, attempted: state.paymentAttempted })); } catch (e) {}
}
function forgetPayment() { try { sessionStorage.removeItem(pendingPaymentKey()); } catch (e) {} }
function resumePayment(params) {
  var saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(pendingPaymentKey()) || 'null'); } catch (e) {}
  if (!saved || !saved.quote || !saved.guest || !saved.intent || typeof saved.guest.first_name !== 'string' || typeof saved.guest.last_name !== 'string' || typeof saved.guest.email !== 'string' || (params.payment_intent && params.payment_intent !== saved.intent)) {
    if (params.payment_intent) state.returnNotice = 'We cannot confirm a reservation from the bank return alone. Contact the venue with payment reference ' + params.payment_intent + '. Do not pay again until its status is checked.';
    return false;
  }
  state.quote = saved.quote; state.selectedUnit = saved.unit; state.selectedCombo = saved.combo;
  state.selectedExtras = saved.extras || {};
  state.checkIn = saved.quote.check_in; state.checkOut = saved.quote.check_out;
  state.adults = saved.quote.adults || 2; state.children = saved.quote.children || 0;
  state.firstName = saved.guest.first_name; state.lastName = saved.guest.last_name;
  state.email = saved.guest.email; state.phone = saved.guest.phone || '';
  state.requests = saved.requests || ''; state.paymentIntentId = saved.intent;
  state.step = 5; state.paymentEnabled = true; state.paymentUncertain = true;
  state.paymentAttempted = saved.attempted !== false || !!saved.authorized;
  if (['released', 'refund_requested', 'contact_venue'].indexOf(saved.recovery) >= 0) {
    state.paymentRecovery = saved.recovery;
    state.paymentUncertain = saved.recovery !== 'released';
    render(); return true;
  }
  if (!Number.isFinite(saved.saved) || Date.now() - saved.saved > 30 * 60000) {
    if (saved.attempted === false && !saved.authorized) {
      forgetPayment(); state.step = 1; state.paymentUncertain = false; state.paymentAttempted = false;
      state.quote = null; state.selectedUnit = null; state.selectedCombo = null; state.paymentIntentId = null;
      return false;
    }
    state.paymentRecovery = 'contact_venue'; render(); return true;
  }
  // The server reads the existing intent before either mounting a card or confirming the booking.
  doGoToPayment();
  return true;
}
function doConfirm() {
  if (state.confirming || state.paymentProcessing) return;
  state.error = null;
  if (quoteExpired()) { render(); return; }
  if (!validateGuest()) return;
  submitBooking();
}
function reviewAfterRelease() {
  if (state.paymentRecovery !== 'released' || state.confirming || state.paymentProcessing) return;
  forgetPayment(); unmountStripeElement();
  state.paymentRecovery = null; state.paymentAuthorized = false; state.paymentUncertain = false; state.confirmationPending = false; state.paymentAttempted = false;
  state.paymentIntentId = null; state.paymentIntentClientSecret = null; state.paymentError = null;
  state.quote = null; state.selectedUnit = null; state.selectedCombo = null; state.error = null; state.step = 1;
  render();
}
function submitBooking() {
  if (state.confirming || ['released', 'refund_requested', 'contact_venue'].indexOf(state.paymentRecovery) >= 0) return;
  state.confirming = true; state.error = null; render();
  apiPost('confirm', {
    hold_token: state.quote ? state.quote.hold_token : '',
    guest: guestDetails(),
    special_requests: state.requests.trim() || null,
    payment_intent_id: state.paymentAuthorized ? state.paymentIntentId : undefined,
    payment_method: state.paymentAuthorized ? 'stripe' : undefined,
    source: state.source,
    recovery_version: 1
  }).then(function(data) {
    state.confirming = false;
    state.paymentProcessing = false;
    if (data.error || data.success !== true) {
      state.error = data.error || 'We could not verify your booking. Please retry confirmation or contact the venue.';
      state.confirmationPending = state.paymentAuthorized;
      state.paymentRecovery = data.payment_recovery || 'unknown';
      if (['released', 'refund_requested', 'contact_venue'].indexOf(state.paymentRecovery) >= 0) {
        state.paymentAuthorized = false;
        state.paymentUncertain = state.paymentRecovery !== 'released';
        state.confirmationPending = false;
        unmountStripeElement(); rememberPayment();
      }
      render(); return;
    }
    forgetPayment();
    unmountStripeElement();
    state.confirmation = data;
    state.step = successStep();
    render();
  }).catch(function() {
    state.confirming = false;
    state.paymentProcessing = false;
    state.confirmationPending = state.paymentAuthorized;
    state.error = state.paymentAuthorized ? 'Your payment may be secured, but we could not verify the booking. Retry confirmation below; do not pay again.' : 'We could not verify your booking. Retry confirmation to check the same booking.';
    render();
  });
}

function doGoToPayment() {
  if (state.paymentProcessing || state.confirming || ['released', 'refund_requested', 'contact_venue'].indexOf(state.paymentRecovery) >= 0) return;
  state.error = null;
  if (!state.paymentAuthorized && !state.paymentUncertain && quoteExpired()) { render(); return; }
  if (!validateGuest()) return;

  // Create a PaymentIntent from the hold token
  state.paymentProcessing = true;
  state.paymentError = null;
  render();

  apiPost('payment-intent', {
    hold_token: state.quote ? state.quote.hold_token : '',
    recovery_version: 1,
    guest: guestDetails(), special_requests: state.requests.trim() || null
  }).then(function(data) {
    state.paymentProcessing = false;
    if (data.code === 'payment_restart_required') {
      unmountStripeElement(); state.paymentAuthorized = false; state.paymentUncertain = false; state.confirmationPending = false;
      state.paymentRecovery = 'released'; state.step = 5; state.error = data.error; rememberPayment(); render(); return;
    }
    if (data.payment_recovery === 'contact_venue' || data.code === 'payment_refunded') {
      unmountStripeElement(); state.paymentAuthorized = false; state.paymentUncertain = true; state.confirmationPending = false;
      state.paymentRecovery = 'contact_venue'; state.step = 5; state.error = data.error; rememberPayment(); render(); return;
    }
    if (data.error) { state.error = data.error; render(); return; }
    if (data.nothing_to_pay) { state.paymentEnabled = false; state.step = 4; submitBooking(); return; }
    if (data.payment_received) {
      state.paymentIntentId = data.payment_intent_id;
      state.paymentAuthorized = true;
      state.step = 5;
      rememberPayment(); submitBooking(); return;
    }
    state.paymentIntentClientSecret = data.client_secret;
    state.paymentIntentId = data.payment_intent_id;
    state.paymentAuthorized = false;
    state.paymentUncertain = false;
    if (data.expires_at && state.quote) state.quote.expires_at = data.expires_at;
    state.stripeRetried = false;
    rememberPayment();
    state.step = 5;
    render();
    // Mount Stripe Elements after DOM is rendered
    if (!state.stripeInstance) {
      loadStripeJs(function() { state.stripeInstance = Stripe(state.stripePublishableKey); mountStripeElement(); });
    } else mountStripeElement();
  }).catch(function() {
    state.paymentProcessing = false;
    state.error = 'Failed to initialize payment. Please try again.';
    render();
  });
}

function unmountStripeElement() {
  if (state.cardElement) {
    try { state.cardElement.unmount(); } catch (e) {}
    state.cardElement = null;
  }
  state.stripeElements = null;
  state.stripeReady = false;
}

function mountStripeElement() {
  if (state.step !== 5 || state.paymentAuthorized || state.paymentUncertain) return;
  unmountStripeElement();

  if (!state.stripeInstance || !state.paymentIntentClientSecret) return;

  // The DOM container is created by the most recent render() pass.
  // On step 5 the render flushes synchronously before we get here,
  // but defensively guard for it anyway.
  var container = document.getElementById('stripe-card-element');
  if (!container) {
    // Race-condition rescue: try again on the next animation frame.
    requestAnimationFrame(mountStripeElement);
    return;
  }

  state.stripeReady = false;
  // IMPORTANT: do NOT call render() inside the Stripe Element
  // lifecycle (mount / ready / change). render() does `$app.innerHTML =
  // html` — that detaches the iframe Stripe just mounted, and
  // confirmPayment then fails with the "Element not mounted" error.
  // The Pay button is updated below via direct DOM manipulation.
  updatePayButton();

  var appearance = {
    theme: (state.style && state.style.theme === 'dark') ? 'night' : 'stripe',
    variables: {
      colorPrimary: (state.style && state.style.primary_color) || '#2d6a4f',
      borderRadius: '8px'
    }
  };

  state.stripeElements = state.stripeInstance.elements({
    clientSecret: state.paymentIntentClientSecret,
    appearance: appearance
  });

  state.cardElement = state.stripeElements.create('payment');
  state.cardElement.mount('#stripe-card-element');

  state.cardElement.on('ready', function() {
    state.stripeReady = true;
    // Direct DOM update — re-rendering would tear out the iframe we
    // just mounted.
    updatePayButton();
  });

  state.cardElement.on('change', function(event) {
    var errEl = document.getElementById('stripe-card-errors');
    if (errEl) errEl.textContent = event.error ? event.error.message : '';
  });

  // If the element fails to load entirely (network, blocked iframe,
  // stale clientSecret), try once with a forced fresh PaymentIntent
  // before giving up. Covers the case where the cached intent is
  // technically still in a reusable status but Stripe's iframe
  // refuses to mount on it (rare but seen).
  state.cardElement.on('loaderror', function(event) {
    var msg = (event && event.error && event.error.message) || 'Card form failed to load.';
    if (!state.stripeRetried) {
      state.stripeRetried = true;
      apiPost('payment-intent', {
        hold_token: state.quote ? state.quote.hold_token : '',
        force_new: true, guest: guestDetails(), special_requests: state.requests.trim() || null,
      }).then(function(data) {
        if (data.error) { state.paymentError = data.error; render(); return; }
        if (data.payment_received) { state.paymentAuthorized = true; rememberPayment(); submitBooking(); return; }
        state.paymentIntentClientSecret = data.client_secret;
        state.paymentIntentId = data.payment_intent_id;
        mountStripeElement();
      }).catch(function() {
        state.paymentError = msg + ' Please go back and try again.';
        state.stripeReady = false;
        render();
      });
      return;
    }
    state.paymentError = msg + ' Please go back and try again.';
    state.stripeReady = false;
    render();
  });
}

/**
 * Update the Pay & Confirm button without a full render. Safe to
 * call during the Stripe Element lifecycle because it touches only
 * the button's attributes / inner HTML — leaves the iframe parent
 * untouched.
 */
function updatePayButton() {
  var buttons = document.querySelectorAll('#w-pay, #w-summary-confirm, #w-retry-confirm');
  var payDisabled = state.paymentProcessing || state.confirming || (!state.paymentAuthorized && !state.paymentUncertain && !state.stripeReady);
  buttons.forEach(function(btn) {
  btn.disabled = payDisabled;
  if (state.paymentProcessing || state.confirming) {
    btn.innerHTML = spinner() + ' Checking...';
  } else if (state.confirmationPending && state.paymentAuthorized) {
    btn.innerHTML = 'Check booking status';
  } else if (state.paymentAuthorized) {
    btn.innerHTML = 'Retry booking confirmation ' + svgArrowRight();
  } else if (state.paymentUncertain) {
    btn.innerHTML = 'Check payment status';
  } else if (!state.stripeReady) {
    btn.innerHTML = spinner() + ' Loading card form...';
  } else {
    btn.innerHTML = svgLock() + ' Pay & Confirm';
  }
  });
  var back = document.getElementById('w-back4');
  if (back) back.disabled = state.paymentProcessing || state.paymentAuthorized || state.paymentUncertain || state.confirming;
}

/**
 * Show a payment error banner via direct DOM manipulation — avoids
 * a full render() that would tear out the Stripe iframe. Used inside
 * the doPayAndConfirm flow when the user can still retry on the same
 * mounted Element (validation error, network blip, etc.).
 */
function showPaymentError(msg) {
  // Use the existing inline error slot under the card form. If it's
  // missing for any reason fall through to render() so the user
  // doesn't lose the error silently.
  var inline = document.getElementById('stripe-card-errors');
  if (inline) {
    inline.textContent = msg || '';
    return;
  }
  state.paymentError = msg;
  render();
}

function doPayAndConfirm() {
  if (state.paymentProcessing || state.confirming || ['released', 'refund_requested', 'contact_venue'].indexOf(state.paymentRecovery) >= 0) return;
  if (state.paymentUncertain && !state.paymentAuthorized) { doGoToPayment(); return; }
  if (state.paymentAuthorized) { submitBooking(); return; }
  if (quoteExpired()) { state.paymentError = 'Your quote expired before payment. Review your stay again.'; render(); return; }
  if (!state.stripeInstance || !state.stripeElements || !state.paymentIntentClientSecret) {
    state.paymentError = 'Payment not initialized. Please go back and try again.';
    render();
    return;
  }
  // Block the confirm() call until the Stripe Element has actually
  // emitted `ready`. Without this gate, an early click (or a stale
  // cached intent that never finishes loading) throws Stripe's
  // "Element not mounted" IntegrationError and the page hangs on
  // \"Processing…\" forever.
  if (!state.stripeReady) {
    state.paymentError = 'Card form is still loading. Please wait a moment and try again.';
    render();
    return;
  }

  state.paymentProcessing = true;
  state.paymentError = null;
  // Do NOT render() here — confirmPayment reads from the live iframe
  // and render() would $app.innerHTML the DOM, detaching the iframe
  // before Stripe finishes reading it (this was the immediate cause
  // of the post-click 'Element not mounted' IntegrationError).
  // updatePayButton() flips the button to its 'Processing…' state
  // without touching the iframe's parent.
  updatePayButton();
  state.paymentAttempted = true;
  rememberPayment();
  // Also clear any visible error toast at the top without re-render.
  var errBanner = document.getElementById('stripe-card-errors');
  if (errBanner) errBanner.textContent = '';

  state.stripeInstance.confirmPayment({
    elements: state.stripeElements,
    confirmParams: {
      return_url: window.location.href, // Fallback for 3D Secure redirects
      payment_method_data: {
        billing_details: {
          name: state.firstName.trim() + ' ' + state.lastName.trim(),
          email: state.email.trim(),
          phone: state.phone.trim() || undefined
        }
      }
    },
    redirect: 'if_required'
  }).then(function(result) {
    if (result.error) {
      state.paymentProcessing = false;
      if (result.error.type === 'api_connection_error') {
        state.paymentUncertain = true; state.paymentError = 'We could not verify the bank response. Check payment status below.'; render(); return;
      }
      // Keep the iframe mounted so the user can retry — show the
      // error inline rather than rerunning render().
      showPaymentError(result.error.message || 'Payment failed. Please try again.');
      updatePayButton();
      return;
    }

    state.paymentProcessing = false;
    var intent = result.paymentIntent;
    if (!intent || intent.id !== state.paymentIntentId || ['succeeded', 'requires_capture'].indexOf(intent.status) < 0) {
      state.paymentUncertain = true;
      state.paymentError = 'Your bank has not confirmed the payment yet. Check payment status before trying again.';
      state.stripeReady = false;
      render(); return;
    }
    state.paymentAuthorized = true;
    rememberPayment();
    submitBooking();
  }).catch(function(err) {
    // confirmPayment itself rejected — typically an IntegrationError
    // (Element not ready) or a network drop. Don't full-render — the
    // iframe is probably still alive and the user can retry.
    state.paymentProcessing = false;
    state.paymentUncertain = true;
    state.paymentError = 'We could not verify the payment outcome. Check payment status below before trying again.';
    render();
    return;
  });
}

/* --- Helpers --- */
function on(id, evt, fn) { var el = document.getElementById(id); if (el) el.addEventListener(evt, fn); }
function onInput(id, fn) {
  var el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('input', function() { fn(el.value); });
  if (el.tagName === 'SELECT') el.addEventListener('change', function() { fn(el.value); });
}
// For text and for a quoted attribute alike: innerHTML leaves both kinds of quote as they are, and a value
// written into value="…" (a prefilled name, a promo code) must not be able to end the attribute.
function esc(s) { if (s === null || s === undefined) return ''; var d = document.createElement('div'); d.textContent = String(s); return d.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function nights() {
  if (!state.checkIn || !state.checkOut) return 1;
  return Math.max(1, Math.round((new Date(state.checkOut) - new Date(state.checkIn)) / 86400000));
}
function formatCurrency(amount) {
  if (amount === null || amount === undefined) return '';
  var loc = ({ en: 'en-US', de: 'de-DE', fr: 'fr-FR', lv: 'lv-LV', ru: 'ru-RU', es: 'es-ES' })[LANG] || 'en-US';
  var currency = (state.confirmation && state.confirmation.currency) || (state.quote && state.quote.currency) || CURRENCY;
  return new Intl.NumberFormat(loc, { style: 'currency', currency: currency }).format(amount);
}
function formatDate(d) {
  if (!d) return '';
  var dt = new Date(d + 'T00:00:00');
  var loc = ({ en: 'en-US', de: 'de-DE', fr: 'fr-FR', lv: 'lv-LV', ru: 'ru-RU', es: 'es-ES' })[LANG] || 'en-US';
  return dt.toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' });
}
function range(a, b) { var r = []; for (var i = a; i <= b; i++) r.push(i); return r; }
function field(label, input) { var id = /id="([^"]+)"/.exec(input); return '<div class="field"><label' + (id ? ' for="' + esc(id[1]) + '"' : '') + '>' + label + '</label>' + input + '</div>'; }
function selectHtml(id, opts, val) {
  var h = '<select id="' + id + '">';
  opts.forEach(function(o) { h += '<option value="' + o + '"' + (val === o ? ' selected' : '') + '>' + o + '</option>'; });
  h += '</select>';
  return h;
}
function errorHtml(msg) { return '<div class="error-box" role="alert"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>' + esc(msg) + '</div>'; }
function extraRateLabel(type) { return ({ per_night: 'per night', per_person: 'per guest', per_guest: 'per guest', per_person_night: 'per guest / night', per_person_per_night: 'per guest / night' })[type] || 'per stay'; }
function spinner() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation:spin .7s linear infinite"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>'; }
function notifyHeight() {
  try { window.parent.postMessage({ type: 'hoteltech-widget-height', height: document.documentElement.scrollHeight }, '*'); } catch (e) {}
}

function getCheapestPrice() {
  var prices = state.calendarPrices;
  var min = Infinity;
  var today = new Date().toISOString().slice(0,10);
  for (var d in prices) {
    if (d >= today && prices[d] > 0 && prices[d] < min) min = prices[d];
  }
  return min === Infinity ? 0 : min;
}

function formatCompactPrice(amount) {
  if (!amount) return '';
  return CURRENCY === 'EUR' ? '\u20ac' + amount : (CURRENCY === 'USD' ? '$' + amount : (CURRENCY === 'GBP' ? '\u00a3' + amount : amount + ' ' + CURRENCY));
}

function svgCalendar() {
  return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
}

function loadCalendarPrices() {
  if (state.calendarPricesLoading) return;
  var start = state.calendarYear + '-' + String(state.calendarMonth + 1).padStart(2, '0') + '-01';
  var endDate = new Date(state.calendarYear, state.calendarMonth + 3, 0);
  var end = endDate.toISOString().slice(0, 10);

  // Skip fetch if we already have prices for a sample day in this range
  var sampleDay = state.calendarYear + '-' + String(state.calendarMonth + 1).padStart(2, '0') + '-15';
  if (state.calendarPrices[sampleDay] !== undefined) return;

  state.calendarPricesLoading = true;
  apiGet('calendar-prices', { start: start, end: end })
    .then(function(data) {
      state.calendarPricesLoading = false;
      if (data.prices) {
        var added = false;
        for (var d in data.prices) {
          if (state.calendarPrices[d] === undefined) added = true;
          state.calendarPrices[d] = data.prices[d];
        }
        // Merge per-day availability so renderMonth can gray out sold-out days.
        // Backend may omit the map entirely on older API versions — treat as
        // "all days available" when absent.
        if (data.availability) {
          for (var ad in data.availability) {
            if (state.calendarAvailability[ad] !== data.availability[ad]) added = true;
            state.calendarAvailability[ad] = data.availability[ad];
          }
        }
        // Only re-render if calendar is still open and we got new data
        if (added && state.calendarOpen) renderCalendarInPlace();
      }
    })
    .catch(function() {
      state.calendarPricesLoading = false;
    });
}

// Update only the calendar popup DOM without rebuilding the entire widget
function renderCalendarInPlace() {
  var popup = document.querySelector('.cal-popup');
  if (!popup) { render(); return; }
  // Rebuild months content
  var monthsEl = popup.querySelector('.cal-months');
  if (monthsEl) {
    var focusedDate = document.activeElement && document.activeElement.getAttribute('data-date');
    var nextMonth = state.calendarMonth + 1;
    var nextYear = state.calendarYear;
    if (nextMonth > 11) { nextMonth = 0; nextYear++; }
    monthsEl.innerHTML = renderMonth(state.calendarYear, state.calendarMonth) + renderMonth(nextYear, nextMonth);
    bindCalendarDays();
    bindCalendarNav();
    if (focusedDate) {
      var restore = Array.from(popup.querySelectorAll('button[data-date]:not(:disabled)')).find(function(el) { return el.getAttribute('data-date') === focusedDate; });
      if (restore) restore.focus({ preventScroll: true });
    }
  }
  notifyHeight();
}

function bindCalendarNav() {
  var popup = document.querySelector('.cal-popup');
  if (popup && !popup.hasAttribute('data-keys-bound')) {
    popup.setAttribute('data-keys-bound', 'true');
    popup.addEventListener('keydown', function(event) {
      if (event.key === 'Escape') { event.preventDefault(); state.calendarOpen = false; render(); return; }
      var buttons = Array.from(popup.querySelectorAll('button:not(:disabled)'));
      if (event.key === 'Tab') {
        if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus(); }
      }
      var offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
      var days = Array.from(popup.querySelectorAll('button[data-date]'));
      var current = days.indexOf(document.activeElement);
      if (offset && current >= 0) {
        event.preventDefault();
        for (var next = current + offset; next >= 0 && next < days.length; next += offset > 0 ? 1 : -1) {
          if (!days[next].disabled) { days[next].focus(); break; }
        }
      }
    });
  }
  on('cal-prev', 'click', function() {
    var now = new Date();
    if (state.calendarYear === now.getFullYear() && state.calendarMonth <= now.getMonth()) return;
    state.calendarMonth--;
    if (state.calendarMonth < 0) { state.calendarMonth = 11; state.calendarYear--; }
    render();
    loadCalendarPrices();
  });
  on('cal-next', 'click', function() {
    state.calendarMonth++;
    if (state.calendarMonth > 11) { state.calendarMonth = 0; state.calendarYear++; }
    render();
    loadCalendarPrices();
  });
}

function openCalendarMonth(date) {
  var chosen = date || (state.config && state.config.today) || new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(chosen)) { state.calendarYear = Number(chosen.slice(0, 4)); state.calendarMonth = Number(chosen.slice(5, 7)) - 1; }
}

function bindCalendarDays() {
  // Skip past days (.disabled). Sold-out days are bound too — the click handler
  // ignores them unless they're flagged .checkout-eligible (valid as a checkout).
  var days = document.querySelectorAll('.cal-day[data-date]:not(.disabled)');
  for (var di = 0; di < days.length; di++) {
    (function(el) {
      el.addEventListener('click', function() {
        var date = el.getAttribute('data-date');
        var isSoldOut = el.classList.contains('sold-out');
        // Sold-out date is only clickable as a checkout pick when eligible.
        // Re-validate at click time (state can change between render + click).
        if (isSoldOut) {
          if (!isCheckoutEligible(date)) return;
          state.checkOut = date;
          state.calendarOpen = false;
          render();
          return;
        }
        if (!state.checkIn || state.pickingCheckout === false) {
          state.checkIn = date;
          state.checkOut = '';
          state.pickingCheckout = true;
        } else {
          if (date <= state.checkIn) {
            state.checkIn = date;
            state.checkOut = '';
          } else {
            state.checkOut = date;
            state.calendarOpen = false;
          }
        }
        render();
      });
    })(days[di]);
  }
}

// SVG icons
function svgSearch() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>'; }
function svgCheck(c) { return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="' + (c || 'currentColor') + '" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>'; }
function svgCheckLg() { return '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>'; }
function svgArrowLeft() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>'; }
function svgArrowRight() { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>'; }
function svgLock() { return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>'; }
function svgClipboard() { return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:4px"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>'; }
function svgCalendarSmall() { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:3px"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'; }
function svgMoon() { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:3px"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>'; }
function svgUsers() { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:3px"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>'; }
function svgBed() { return '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:3px"><path d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v-2a2 2 0 012-2h8a2 2 0 012 2v2"/></svg>'; }
function svgStar() { return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-2px;margin-right:3px"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'; }

/* --- Apply style config --- */
function applyStyle(cfg) {
  var s = cfg.style || {};
  state.style = s;
  var root = document.documentElement;
  var theme = s.theme || THEME;
  if (theme === 'dark') root.setAttribute('data-theme', 'dark');
  if (s.primary_color) root.style.setProperty('--primary', s.primary_color);
  if (s.border_radius) root.style.setProperty('--radius', s.border_radius + 'px');
  if (s.font_family) root.style.setProperty('--font', s.font_family);
  if (s.bg_color) root.style.setProperty('--bg', s.bg_color);
  if (s.text_color) root.style.setProperty('--text', s.text_color);
  if (s.button_style) root.setAttribute('data-button-style', s.button_style);
  // Inject admin-supplied custom CSS *last* so it can override any
  // computed styles. Re-injects on every config refresh by replacing
  // the previous tag (no leak across applyStyle calls).
  if (s.custom_css) {
    var prev = document.getElementById('hoteltech-custom-css');
    if (prev) prev.remove();
    var tag = document.createElement('style');
    tag.id = 'hoteltech-custom-css';
    tag.textContent = String(s.custom_css);
    document.head.appendChild(tag);
  }
  if (cfg.currency) CURRENCY = cfg.currency;
}

/* --- Load Stripe.js lazily --- */
function loadStripeJs(cb) {
  if (typeof Stripe !== 'undefined') { cb(); return; }
  var s = document.createElement('script');
  s.src = 'https://js.stripe.com/v3/';
  s.async = true;
  s.onload = cb;
  s.onerror = function() {
    state.paymentError = 'The secure card form could not load. Check your connection and reload the card form below.';
    state.stripeReady = false;
    if (state.step === 5) render();
  };
  document.head.appendChild(s);
}

/* --- Spin keyframe (inline for spinner) --- */
var styleTag = document.createElement('style');
styleTag.textContent = '@keyframes spin{to{transform:rotate(360deg)}}';
document.head.appendChild(styleTag);

/* --- Init --- */
var lastConfigLoadAt = 0;

apiGet('config').then(function(data) {
  state.config = data;
  state.loading = false;
  lastConfigLoadAt = Date.now();
  applyStyle(data);

  // Initialize Stripe if payment is enabled
  if (data.payment_enabled && data.stripe_publishable_key) {
    state.paymentEnabled = true;
    state.stripePublishableKey = data.stripe_publishable_key;
    loadStripeJs(function() {
      state.stripeInstance = Stripe(state.stripePublishableKey);
      if (state.step === 5 && !state.paymentAuthorized && state.paymentIntentClientSecret) mountStripeElement();
    });
  }

  // Read URL params for pre-fill (from chat widget "Book Now" links)
  var urlParams = {};
  try {
    var sp = new URLSearchParams(window.location.search);
    sp.forEach(function(v, k) { urlParams[k] = v; });
  } catch(e) {}

  // Sensible default dates (overridden by URL params if present)
  var d = new Date((data.today || new Date().toISOString().slice(0, 10)) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  state.checkIn = urlParams.check_in || d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 2);
  state.checkOut = urlParams.check_out || d.toISOString().slice(0, 10);

  if (urlParams.adults) state.adults = Math.max(1, Math.min(10, parseInt(urlParams.adults) || 2));
  if (urlParams.children) state.children = Math.max(0, Math.min(6, parseInt(urlParams.children) || 0));

  // A query string is never proof that a payment or booking succeeded.
  if (urlParams.payment_intent || urlParams.payment_intent_client_secret) {
    try {
      var cleanUrl = new URL(window.location.href);
      ['payment_intent', 'payment_intent_client_secret', 'redirect_status'].forEach(function(k) { cleanUrl.searchParams.delete(k); });
      history.replaceState(null, '', cleanUrl.toString());
    } catch (e) {}
  }
  if (resumePayment(urlParams)) return;

  render();

  // If a room is pre-selected via URL, auto-search and jump to step 2
  if (urlParams.room && state.checkIn && state.checkOut) {
    state.searching = true;
    render();
    apiGet('availability', { check_in: state.checkIn, check_out: state.checkOut, adults: state.adults, children: state.children })
      .then(function(avail) {
        state.searching = false;
        state.available = avail.available || avail.data || [];
        // Pre-select the matching room
        var targetId = urlParams.room;
        var matched = state.available.find(function(u) { return String(u.id) === String(targetId); });
        if (matched) {
          state.selectedUnit = matched;
          state.step = 3; // Jump to extras step
        } else if (state.available.length) {
          state.step = 2; // Show available rooms
        }
        render();
      })
      .catch(function() {
        state.searching = false;
        render();
      });
  }
}).catch(function() {
  state.loading = false;
  state.error = 'Unable to load booking configuration. Please refresh the page.';
  render();
});

/* --- Refresh config when tab becomes visible after a long pause ---
 * If the admin rotates the Stripe publishable key while a guest has the
 * widget open in a background tab, the cached key would 400 on the
 * eventual click. We re-fetch when the tab returns after 5+ minutes,
 * but only if the guest hasn't started the payment step (otherwise the
 * already-mounted Stripe Elements would be torn out from under them).
 */
document.addEventListener('visibilitychange', function () {
  if (document.hidden) return;
  if (Date.now() - lastConfigLoadAt < 5 * 60 * 1000) return;
  // Don't disrupt an active payment flow — Stripe Elements is already
  // mounted with the existing publishable key and re-keying mid-flight
  // breaks the iframe.
  if (state.step >= 4 || state.stripeElements) return;

  apiGet('config').then(function (data) {
    lastConfigLoadAt = Date.now();
    var keyChanged = state.stripePublishableKey !== (data.stripe_publishable_key || null);
    state.config = data;
    if (keyChanged && data.payment_enabled && data.stripe_publishable_key) {
      state.stripePublishableKey = data.stripe_publishable_key;
      loadStripeJs(function () {
        state.stripeInstance = Stripe(state.stripePublishableKey);
      });
    }
    if (state.config && state.config.currency_mismatch !== undefined) {
      // Mismatch banner needs a re-render even if nothing else changed.
      render();
    }
  }).catch(function () {
    // Silent — widget keeps using its cached config; next genuine action
    // will surface the failure properly.
  });
});

})();
</script>
</body>
</html>
