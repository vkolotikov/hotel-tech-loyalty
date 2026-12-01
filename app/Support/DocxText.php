<?php

namespace App\Support;

use DOMDocument;
use DOMElement;
use DOMNode;
use ZipArchive;

/**
 * The words of a Word file, read from its own XML. A reader that builds the whole document (pictures, styles,
 * numbering) fails on the first thing it cannot build — a logo saved as EMF or SVG is enough — and the file is then
 * "not readable" although every word of it is. Only text is wanted here, so only text is read: paragraphs in order,
 * a table as one line per row, text inside content controls and text boxes, a tab and a line break as space.
 * Text a tracked change deleted is no longer in the document and is left out.
 */
final class DocxText
{
    private const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

    private const MAX_PART_BYTES = 40 * 1024 * 1024;

    public static function read(string $path): ?string
    {
        if (! class_exists(ZipArchive::class)) {
            return null;
        }
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            return null;
        }
        try {
            $stat = $zip->statName('word/document.xml');
            if ($stat === false || $stat['size'] > self::MAX_PART_BYTES) {
                return null;
            }
            $xml = $zip->getFromName('word/document.xml');
        } finally {
            $zip->close();
        }
        if (! is_string($xml) || $xml === '') {
            return null;
        }
        $dom = new DOMDocument();
        // No entity substitution and no network: a document is data, never a place to load anything from.
        if (! @$dom->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT | LIBXML_PARSEHUGE)) {
            return null;
        }
        $body = $dom->getElementsByTagNameNS(self::W, 'body')->item(0);
        if (! $body instanceof DOMElement) {
            return null;
        }
        $text = trim(preg_replace("/\n{3,}/", "\n\n", self::blocks($body)) ?? '');

        return $text === '' ? null : $text;
    }

    /** Paragraphs and tables in reading order, whatever wraps them (a content control, a text box, a cell). */
    private static function blocks(DOMNode $node): string
    {
        $out = '';
        foreach ($node->childNodes as $child) {
            if (! $child instanceof DOMElement) {
                continue;
            }
            if ($child->namespaceURI === self::W && $child->localName === 'p') {
                $line = trim(preg_replace('/[ \t]+/', ' ', self::inline($child)) ?? '');
                // A text box anchored in this paragraph is its own block, read after the paragraph's words.
                $boxes = self::textBoxes($child);
                $out .= ($line !== '' ? $line."\n" : '').$boxes;
            } elseif ($child->namespaceURI === self::W && $child->localName === 'tbl') {
                $out .= self::table($child)."\n";
            } elseif (self::skipped($child)) {
                continue;
            } else {
                $out .= self::blocks($child);
            }
        }

        return $out;
    }

    private static function table(DOMElement $table): string
    {
        $rows = '';
        foreach ($table->childNodes as $row) {
            if (! $row instanceof DOMElement || $row->localName !== 'tr') {
                // A content control may wrap rows.
                if ($row instanceof DOMElement && ! self::skipped($row) && $row->localName !== 'tblPr' && $row->localName !== 'tblGrid') {
                    $rows .= self::table($row);
                }

                continue;
            }
            $cells = [];
            foreach ($row->childNodes as $cell) {
                if ($cell instanceof DOMElement && $cell->localName === 'tc') {
                    $cells[] = trim(str_replace("\n", ' ', trim(self::blocks($cell))));
                } elseif ($cell instanceof DOMElement && $cell->localName === 'sdt') {
                    foreach ($cell->getElementsByTagNameNS(self::W, 'tc') as $inner) {
                        $cells[] = trim(str_replace("\n", ' ', trim(self::blocks($inner))));
                    }
                }
            }
            if (array_filter($cells, fn ($cell) => $cell !== '')) {
                $rows .= implode(' | ', $cells)."\n";
            }
        }

        return $rows;
    }

    /** The words of one paragraph: runs, hyperlinks, inserted text and inline content controls. */
    private static function inline(DOMNode $node): string
    {
        $out = '';
        foreach ($node->childNodes as $child) {
            if (! $child instanceof DOMElement || self::skipped($child)) {
                continue;
            }
            if ($child->namespaceURI === self::W) {
                $out .= match ($child->localName) {
                    't' => $child->textContent,
                    'tab' => ' ',
                    'br', 'cr' => ' ',
                    'noBreakHyphen' => '-',
                    // Properties, and text boxes (read as their own blocks) hold no words of this line.
                    'pPr', 'rPr', 'drawing', 'pict', 'object', 'txbxContent', 'fldChar', 'instrText', 'footnoteReference', 'endnoteReference' => '',
                    default => self::inline($child),
                };
            } elseif ($child->localName !== 'AlternateContent') {
                $out .= self::inline($child);
            }
        }

        return $out;
    }

    /** Text boxes of a paragraph. A box is stored twice (the drawing and its older fallback): the first copy is read. */
    private static function textBoxes(DOMElement $paragraph): string
    {
        $out = '';
        $seen = [];
        foreach ($paragraph->getElementsByTagNameNS(self::W, 'txbxContent') as $box) {
            for ($up = $box->parentNode; $up !== null && $up !== $paragraph; $up = $up->parentNode) {
                if ($up instanceof DOMElement && $up->localName === 'Fallback') {
                    continue 2;
                }
            }
            $text = self::blocks($box);
            if ($text !== '' && ! isset($seen[$text])) {
                $seen[$text] = true;
                $out .= $text;
            }
        }
        if ($out === '') {
            // An older file has only the fallback form.
            foreach ($paragraph->getElementsByTagNameNS(self::W, 'txbxContent') as $box) {
                $text = self::blocks($box);
                if ($text !== '' && ! isset($seen[$text])) {
                    $seen[$text] = true;
                    $out .= $text;
                }
            }
        }

        return $out;
    }

    /** Deleted text, moved-away text and the section's own properties are not the document's words. */
    private static function skipped(DOMElement $node): bool
    {
        return $node->namespaceURI === self::W && in_array($node->localName, ['del', 'moveFrom', 'delText', 'sectPr', 'tblPr', 'tblGrid', 'trPr', 'tcPr', 'sdtPr', 'sdtEndPr'], true);
    }
}
