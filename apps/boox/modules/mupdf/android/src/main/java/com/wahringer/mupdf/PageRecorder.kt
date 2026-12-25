package com.wahringer.mupdf

import com.artifex.mupdf.fitz.Font
import com.artifex.mupdf.fitz.Image
import com.artifex.mupdf.fitz.Matrix
import com.artifex.mupdf.fitz.Point
import com.artifex.mupdf.fitz.Quad
import com.artifex.mupdf.fitz.Rect
import com.artifex.mupdf.fitz.StructuredTextWalker
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Writes down what MuPDF reports about a page as one row of 32-bit floats, which
 * crosses to JavaScript in one piece and without rounding. `index.ts` reads it:
 * the bounds of the page, then events, each a code followed by its values.
 */
internal class PageRecorder(bounds: Rect) : StructuredTextWalker {
  private var values = FloatArray(4096)
  private var size = 0
  private val fonts = LinkedHashMap<Map<String, Any>, Int>()

  init {
    add(bounds)
  }

  fun result(): Map<String, Any> {
    val bytes = ByteBuffer.allocate(size * 4).order(ByteOrder.LITTLE_ENDIAN)
    bytes.asFloatBuffer().put(values, 0, size)
    return mapOf("events" to bytes.array(), "fonts" to fonts.keys.toList())
  }

  override fun onImageBlock(bbox: Rect, transform: Matrix, image: Image) {
    add(IMAGE)
    add(bbox)
  }

  override fun onVector(bbox: Rect, info: StructuredTextWalker.VectorInfo, argb: Int) {
    add(if (info.isStroked) STROKE else FILL)
    add(bbox)
  }

  override fun beginLine(bbox: Rect, wmode: Int, dir: Point) {
    add(BEGIN_LINE)
    add(bbox)
    add(dir.x, dir.y)
  }

  override fun onChar(c: Int, origin: Point, font: Font, size: Float, quad: Quad, argb: Int, flags: Int, bidi: Int) {
    add(CHAR, c.toFloat(), minOf(quad.ul_x, quad.ll_x), maxOf(quad.ur_x, quad.lr_x), origin.y, size, indexOf(font).toFloat())
  }

  override fun endLine() = add(END_LINE)

  override fun beginTextBlock(bbox: Rect, flags: Int) = Unit
  override fun endTextBlock() = Unit
  override fun beginStruct(standard: String?, raw: String?, index: Int) = Unit
  override fun endStruct() = Unit

  private fun indexOf(font: Font): Int {
    val key = mapOf("name" to font.name, "bold" to font.isBold, "italic" to font.isItalic, "mono" to font.isMono)
    return fonts.getOrPut(key) { fonts.size }
  }

  private fun add(rect: Rect) = add(rect.x0, rect.y0, rect.x1, rect.y1)

  private fun add(vararg more: Float) {
    if (size + more.size > values.size) values = values.copyOf(values.size * 2)
    more.copyInto(values, size)
    size += more.size
  }

  private companion object {
    const val IMAGE = 0f
    const val STROKE = 1f
    const val FILL = 2f
    const val BEGIN_LINE = 3f
    const val CHAR = 4f
    const val END_LINE = 5f
  }
}
