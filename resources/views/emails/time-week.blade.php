{{-- HexaTech Time Planner's Monday email: last week in short (2026-11-29). Inline styles, as every email: mail clients drop <style>. --}}
<!DOCTYPE html>
<html lang="{{ $locale }}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{{ $subject }}</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1c1c1e;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7;">
  <tr>
    <td align="center" style="padding:24px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">
        <tr>
          <td style="background:#141c2b;padding:24px 28px;color:#ffffff;">
            <p style="margin:0;font-size:12px;letter-spacing:1px;font-weight:700;color:#facc15;text-transform:uppercase;">{{ $eyebrow }}</p>
            <h1 style="margin:8px 0 0;font-size:22px;font-weight:700;">{{ $heading }}</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;font-size:15px;line-height:1.5;">
            <p style="margin:0 0 8px;">{{ $greeting }}</p>
            <p style="margin:0 0 4px;font-size:18px;font-weight:700;">{{ $mine }}</p>
            <p style="margin:0 0 8px;color:#3c3c43;">{{ $level }}@if ($streak) · {{ $streak }}@endif</p>
            @if ($winnersTitle)
              <h2 style="margin:20px 0 8px;font-size:16px;font-weight:700;">{{ $winnersTitle }}</h2>
              @foreach ($winners as $winner)
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e5ea;">
                  <tr>
                    <td style="padding:10px 12px 10px 0;width:28px;vertical-align:top;font-weight:700;">{{ $winner['rank'] }}.</td>
                    <td style="padding:10px 0;vertical-align:top;font-weight:600;">{{ $winner['name'] }}</td>
                    <td style="padding:10px 0;vertical-align:top;text-align:right;color:#6e6e73;white-space:nowrap;">{{ $winner['points'] }}</td>
                  </tr>
                </table>
              @endforeach
            @endif
            @if ($team)
              <p style="margin:16px 0 0;color:#3c3c43;">{{ $team }}</p>
            @endif
            <p style="margin:28px 0 0;text-align:center;">
              <a href="{{ $openUrl }}" style="display:inline-block;background:#141c2b;color:#ffffff;padding:12px 24px;border-radius:10px;font-weight:600;text-decoration:none;">{{ $open }}</a>
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 28px 24px;font-size:12px;color:#6e6e73;border-top:1px solid #e5e5ea;">{{ $footer }}</td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
