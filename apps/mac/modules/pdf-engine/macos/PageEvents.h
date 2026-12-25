#pragma once
#include <stddef.h>
#include <stdint.h>

/// The few MuPDF calls the PDF engine needs. MuPDF reports errors with longjmp,
/// which must not cross Swift, so this wrapper is in C. `fl_` keeps its names apart from MuPDF's.

typedef struct PdfFile PdfFile;

enum { PDF_OPENED = 0, PDF_UNREADABLE = 1, PDF_PASSWORD = 2 };

/// Keeps its own copy of the bytes. Sets `status`; NULL unless it is PDF_OPENED.
PdfFile *fl_pdf_open(const void *bytes, size_t length, int *status);
void fl_pdf_close(PdfFile *file);
int fl_pdf_page_count(PdfFile *file);
/// `key` is "info:Title" or "info:Author". Returns 0 when there is no such entry.
int fl_pdf_metadata(PdfFile *file, const char *key, char *value, int size);

/// What is on a page, in the order MuPDF reports it, as one row of numbers.
/// It starts with the page's left, top, right and bottom. Each event follows as
/// its number and its values; read-page.ts takes them apart.
typedef struct {
  float *values;
  size_t count;
  /// One line per font: "bold italic mono name", with 0 or 1 for the first three.
  char *fonts;
} PageEvents;

/// Returns 0 when the page can't be read. Free the result with `page_events_free`.
int fl_pdf_read_page(PdfFile *file, int index, PageEvents *events);
void page_events_free(PageEvents *events);

/// The page as an SVG with its letters as outlines, from its own corner.
/// Returns NULL when the page can't be drawn. Free the result with `free`.
char *fl_pdf_draw_page(PdfFile *file, int index);
