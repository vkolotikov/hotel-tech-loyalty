<?php

return [
    'token' => env('FDS_CRM_MAIL_TOKEN', ''),

    // The mail bridge holds one owner's mailboxes behind that one token, so only these organisations may connect a
    // mailbox through it (ids, comma-separated). Any other organisation has no mailbox and can create no connection.
    'bridge_organizations' => array_values(array_filter(array_map('intval', explode(',', (string) env('CRM_MAIL_BRIDGE_ORGANIZATIONS', '19'))))),
];
