<?php

namespace App\Traits;

/**
 * A required column sent empty keeps what it has.
 *
 * Many forms' rules accept null for a field ("nullable") whose column the table requires. Emptying such a field —
 * a select set back to "none", a number box cleared — then failed the WHOLE save with a database error and a 500
 * (Nightwatch, 26 November 2026: a lead's `inquiry_type`, eleven times in two hours; on 3 December the same request
 * still failed for a lead's priority, a company's payment terms and a planner task's status).
 *
 * A model that uses this trait names those columns in `REQUIRED`. On save, a null for one of them is "not given":
 * an existing row keeps its value, a new row gets the table's own default, and the rest of the save goes through.
 *
 * It is a list per model ON PURPOSE, never "every NOT NULL column": for some columns a null is a mistake that must
 * stay loud (an erased member's card token was once nulled by accident; quietly keeping the old token would have
 * hidden that). List only fields a person may leave empty in a form, each with a default in the table.
 */
trait KeepsRequiredColumns
{
    public static function bootKeepsRequiredColumns(): void
    {
        static::saving(function (self $model): void {
            foreach (static::REQUIRED as $column) {
                if (!array_key_exists($column, $model->attributes) || $model->attributes[$column] !== null) {
                    continue;
                }
                if ($model->exists && $model->getRawOriginal($column) !== null) {
                    $model->attributes[$column] = $model->getRawOriginal($column);
                } else {
                    unset($model->attributes[$column]);
                }
            }
        });
    }
}
