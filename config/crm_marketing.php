<?php

return [
    'origin' => env('CRM_MARKETING_ORIGIN'),
    'meta_client' => env('CRM_META_CLIENT_ID'),
    'meta_secret' => env('CRM_META_CLIENT_SECRET'),
    'google_client' => env('CRM_GOOGLE_CLIENT_ID'),
    'google_secret' => env('CRM_GOOGLE_CLIENT_SECRET'),
    'google_developer' => env('CRM_GOOGLE_DEVELOPER_TOKEN'),
    'uploads' => env('CRM_GOOGLE_VERIFIED_UPLOADS', false),
    'version' => 'v24',
];
