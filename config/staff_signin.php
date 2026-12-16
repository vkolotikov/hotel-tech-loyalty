<?php

// Separate clients from the integrations that read a customer's marketing data.
return [
    'google' => [
        'client_id' => env('SIGNIN_GOOGLE_CLIENT_ID'),
        'secret' => env('SIGNIN_GOOGLE_CLIENT_SECRET'),
    ],
    'apple' => [
        'client_id' => env('SIGNIN_APPLE_SERVICES_ID'),
        'team_id' => env('SIGNIN_APPLE_TEAM_ID'),
        'key_id' => env('SIGNIN_APPLE_KEY_ID'),
        'private_key' => env('SIGNIN_APPLE_PRIVATE_KEY'),
    ],
    'microsoft' => [
        'client_id' => env('SIGNIN_MICROSOFT_CLIENT_ID'),
        'secret' => env('SIGNIN_MICROSOFT_CLIENT_SECRET'),
    ],
];
