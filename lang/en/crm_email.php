<?php

return [
    'conversation_changed' => 'A new message has arrived since this recommendation. Generate again to check who should reply.',
    'delivery_changed' => 'The previous recommendation used a message with unconfirmed delivery. Generate again to use the current conversation.',
    'check_agreement' => 'Check the price against the current approved quote before sharing a figure.',
    'enquiry_subject' => 'Your enquiry',
    'confirm_details' => 'I’ll check the outstanding details and come back to you with a confirmed offer.',
    'check_price' => 'Confirm the applicable price and currency before quoting a figure.',
    'check_specification' => 'Confirm the outstanding specification or timing before making a commitment.',
    'check_terms' => 'A sentence about payment or agreed terms was removed: nobody authorised it. Add an instruction in the comment if it should be said.',
    'check_missing_offer' => 'Check that the draft gives the approved :total for :quantity units and any requested unit price.',
    'check_project_price' => 'A price was already given for this enquiry, and this draft states a different figure. Check which applies.',
    'check_open_points' => 'This draft is long and names many open points. Keep the two or three that decide the order; the rest can go with the proof or the quotation.',
    // The brand set how many open points an email names (EmailSettings `open_points_named`): one or two.
    'check_open_points_named' => '{1} This draft is long and names many open points. Keep the one that decides the order; the rest can go with the proof or the quotation.|{2} This draft is long and names many open points. Keep the two that decide the order; the rest can go with the proof or the quotation.',
    'check_never_say' => 'This draft uses wording the brand asked never to use: :phrases. Reword it before it goes out.',
    'check_other_quote' => 'Another message of ours to this customer names a figure in another currency (:figure). Check which applies before this price goes out.',
    'check_attachment' => 'The customer mentions an attachment. The assistant cannot open attachments: look at the file in the mailbox before this goes out.',
    'check_market' => 'Our prices exist only in :listed and this enquiry looks like :market. The draft states no price: quote by hand in the comment, or add this market\'s prices to the knowledge answers.',
    'suppressed' => 'This address is on the email suppression list.',
    'opted_out' => 'The contact has opted out of sales email.',
    'declined' => 'This opportunity is marked as declined or lost.',
    'quote_changed' => 'The quote has changed or expired since this draft. Generate again using the current record.',
    'unverified_price' => 'Check the price and currency against an authorised source before sharing a figure.',
    'commercial_review' => 'This draft needs a commercial review. Check the open questions and generate again.',
];
