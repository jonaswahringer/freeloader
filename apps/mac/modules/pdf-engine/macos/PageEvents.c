#include "PageEvents.h"
#include <mupdf/fitz.h>
#include <stdlib.h>
#include <string.h>

enum { IMAGE = 1, VECTOR = 2, BEGIN_LINE = 3, CHAR = 4, END_LINE = 5 };
enum { MAX_FONTS = 4096 };

struct PdfFile {
  fz_context *context;
  fz_document *document;
};

PdfFile *fl_pdf_open(const void *bytes, size_t length, int *status) {
  *status = PDF_UNREADABLE;
  fz_context *ctx = fz_new_context(NULL, NULL, FZ_STORE_DEFAULT);
  if (!ctx) return NULL;
  // Damaged files are common, and what MuPDF prints about them could quote a book.
  fz_set_warning_callback(ctx, NULL, NULL);
  fz_set_error_callback(ctx, NULL, NULL);

  fz_document *document = NULL;
  fz_buffer *buffer = NULL;
  fz_stream *stream = NULL;
  fz_var(document);
  fz_var(buffer);
  fz_var(stream);
  fz_try(ctx) {
    fz_register_document_handlers(ctx);
    buffer = fz_new_buffer_from_copied_data(ctx, bytes, length);
    stream = fz_open_buffer(ctx, buffer);
    document = fz_open_document_with_stream(ctx, "application/pdf", stream);
    *status = fz_needs_password(ctx, document) ? PDF_PASSWORD : fz_count_pages(ctx, document) > 0 ? PDF_OPENED : PDF_UNREADABLE;
  }
  fz_always(ctx) {
    fz_drop_stream(ctx, stream);
    fz_drop_buffer(ctx, buffer);
  }
  fz_catch(ctx) *status = PDF_UNREADABLE;

  PdfFile *file = *status == PDF_OPENED ? malloc(sizeof *file) : NULL;
  if (!file) {
    fz_drop_document(ctx, document);
    fz_drop_context(ctx);
    return NULL;
  }
  file->context = ctx;
  file->document = document;
  return file;
}

void fl_pdf_close(PdfFile *file) {
  if (!file) return;
  fz_drop_document(file->context, file->document);
  fz_drop_context(file->context);
  free(file);
}

int fl_pdf_page_count(PdfFile *file) {
  int count = 0;
  fz_var(count);
  fz_try(file->context) count = fz_count_pages(file->context, file->document);
  fz_catch(file->context) return 0;
  return count;
}

int fl_pdf_metadata(PdfFile *file, const char *key, char *value, int size) {
  int length = -1;
  fz_var(length);
  fz_try(file->context) length = fz_lookup_metadata(file->context, file->document, key, value, size);
  fz_catch(file->context) return 0;
  return length > 0;
}

/// Grows with MuPDF's allocator, which throws instead of returning NULL.
typedef struct {
  fz_context *ctx;
  float *values;
  size_t count, capacity;
} Row;

static void add(Row *row, const float *values, size_t count) {
  if (row->count + count > row->capacity) {
    size_t capacity = row->capacity ? row->capacity * 2 : 8192;
    row->values = fz_realloc_array(row->ctx, row->values, capacity, float);
    row->capacity = capacity;
  }
  memcpy(row->values + row->count, values, count * sizeof(float));
  row->count += count;
}
#define ADD(row, ...) add(row, (float[]){__VA_ARGS__}, sizeof((float[]){__VA_ARGS__}) / sizeof(float))

static int font_index(fz_font **fonts, int *count, fz_font *font) {
  for (int i = *count - 1; i >= 0; i--)
    if (fonts[i] == font) return i;
  if (*count == MAX_FONTS) return 0;
  fonts[*count] = font;
  return (*count)++;
}

static void add_block(Row *row, fz_stext_block *block, fz_font **fonts, int *font_count) {
  fz_rect b = block->bbox;
  if (block->type == FZ_STEXT_BLOCK_IMAGE) ADD(row, IMAGE, b.x0, b.y0, b.x1, b.y1);
  if (block->type == FZ_STEXT_BLOCK_VECTOR) ADD(row, VECTOR, b.x0, b.y0, b.x1, b.y1, (block->u.v.flags & FZ_STEXT_VECTOR_IS_STROKED) != 0);
  if (block->type != FZ_STEXT_BLOCK_TEXT) return;
  for (fz_stext_line *line = block->u.t.first_line; line; line = line->next) {
    ADD(row, BEGIN_LINE, line->bbox.x0, line->bbox.y0, line->bbox.x1, line->bbox.y1, line->dir.x, line->dir.y);
    for (fz_stext_char *c = line->first_char; c; c = c->next) {
      fz_quad q = c->quad;
      ADD(row, CHAR, c->c, fz_min(q.ul.x, q.ll.x), fz_max(q.ur.x, q.lr.x), c->origin.y, c->size, font_index(fonts, font_count, c->font));
    }
    ADD(row, END_LINE);
  }
}

int fl_pdf_read_page(PdfFile *file, int index, PageEvents *events) {
  fz_context *ctx = file->context;
  fz_page *page = NULL;
  fz_stext_page *text = NULL;
  fz_font **fonts = NULL;
  fz_buffer *names = NULL;
  Row row = {ctx, NULL, 0, 0};
  int font_count = 0, ok = 1;
  memset(events, 0, sizeof *events);
  fz_var(page);
  fz_var(text);
  fz_var(fonts);
  fz_var(names);
  fz_var(row);
  fz_try(ctx) {
    page = fz_load_page(ctx, file->document, index);
    // The same options as packages/pdf-mupdf/src/index.ts, or the two engines would differ.
    fz_stext_options options;
    fz_init_stext_options(ctx, &options);
    fz_parse_stext_options(ctx, &options, "preserve-whitespace,preserve-images,vectors");
    text = fz_new_stext_page_from_page(ctx, page, &options);
    fonts = fz_malloc_array(ctx, MAX_FONTS, fz_font *);

    fz_rect bounds = fz_bound_page(ctx, page);
    ADD(&row, bounds.x0, bounds.y0, bounds.x1, bounds.y1);
    for (fz_stext_block *block = text->first_block; block; block = block->next) add_block(&row, block, fonts, &font_count);

    names = fz_new_buffer(ctx, 256);
    for (int i = 0; i < font_count; i++)
      fz_append_printf(ctx, names, "%d %d %d %s\n", fz_font_is_bold(ctx, fonts[i]) != 0, fz_font_is_italic(ctx, fonts[i]) != 0,
                       fz_font_is_monospaced(ctx, fonts[i]) != 0, fz_font_name(ctx, fonts[i]));

    events->values = malloc(row.count * sizeof(float));
    events->fonts = strdup(fz_string_from_buffer(ctx, names));
    if (!events->values || !events->fonts) fz_throw(ctx, FZ_ERROR_SYSTEM, "out of memory");
    memcpy(events->values, row.values, row.count * sizeof(float));
    events->count = row.count;
  }
  fz_always(ctx) {
    fz_free(ctx, row.values);
    fz_free(ctx, fonts);
    fz_drop_buffer(ctx, names);
    fz_drop_stext_page(ctx, text);
    fz_drop_page(ctx, page);
  }
  fz_catch(ctx) {
    page_events_free(events);
    ok = 0;
  }
  return ok;
}

void page_events_free(PageEvents *events) {
  free(events->values);
  free(events->fonts);
  memset(events, 0, sizeof *events);
}

char *fl_pdf_draw_page(PdfFile *file, int index) {
  fz_context *ctx = file->context;
  fz_page *page = NULL;
  fz_buffer *svg = NULL;
  fz_output *output = NULL;
  fz_device *device = NULL;
  char *result = NULL;
  fz_var(page);
  fz_var(svg);
  fz_var(output);
  fz_var(device);
  fz_var(result);
  fz_try(ctx) {
    page = fz_load_page(ctx, file->document, index);
    fz_rect bounds = fz_bound_page(ctx, page);
    svg = fz_new_buffer(ctx, 1 << 16);
    output = fz_new_output_with_buffer(ctx, svg);
    // What the writer "svg" with "text=path" does in packages/pdf-mupdf/src/index.ts.
    fz_svg_device_options options;
    fz_parse_svg_device_options(ctx, &options, "text=path");
    device = fz_new_svg_device_with_options(ctx, output, bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, &options);
    fz_run_page(ctx, page, device, fz_translate(-bounds.x0, -bounds.y0), NULL);
    fz_close_device(ctx, device);
    fz_close_output(ctx, output);
    result = strdup(fz_string_from_buffer(ctx, svg));
  }
  fz_always(ctx) {
    fz_drop_device(ctx, device);
    fz_drop_output(ctx, output);
    fz_drop_buffer(ctx, svg);
    fz_drop_page(ctx, page);
  }
  fz_catch(ctx) return NULL;
  return result;
}
