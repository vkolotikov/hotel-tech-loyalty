Your HexaTech code is {{ $code }}.

@if ($provider)
Enter this code only if you chose to connect {{ ucfirst($provider) }} to your HexaTech account. This will let you sign in with {{ ucfirst($provider) }} in future.
@else
Enter this code in the browser where you started signing in or registering for a trial.
@endif

It expires in 10 minutes. Never share this code with anyone. If you did not request it, ignore this email.
