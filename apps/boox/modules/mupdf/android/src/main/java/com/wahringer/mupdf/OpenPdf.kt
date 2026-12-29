package com.wahringer.mupdf

import android.content.Context
import android.net.Uri
import com.artifex.mupdf.fitz.Buffer
import com.artifex.mupdf.fitz.Document
import com.artifex.mupdf.fitz.DocumentWriter
import com.artifex.mupdf.fitz.Matrix
import com.artifex.mupdf.fitz.Rect
import expo.modules.kotlin.sharedobjects.SharedObject
import java.io.File
import java.io.FileNotFoundException
import java.security.DigestInputStream
import java.security.MessageDigest

/**
 * A PDF on storage. MuPDF reads the parts it needs from there, so a large file
 * is never in memory as a whole.
 *
 * `problem` is "password" or "unreadable" when the file can't be read.
 */
class OpenPdf private constructor(
  private val copy: File,
  val sha256: String,
  private var document: Document?,
  val problem: String?,
) : SharedObject() {
  val pageCount = document?.countPages() ?: 0
  val title = document?.getMetaData("info:Title")
  val author = document?.getMetaData("info:Author")

  fun readPage(index: Int): Map<String, Any> {
    val page = checkNotNull(document) { "The PDF is closed" }.loadPage(index)
    try {
      val text = page.toStructuredText("preserve-whitespace,preserve-images,vectors")
      try {
        return PageRecorder(page.bounds).also(text::walk).result()
      } finally {
        text.destroy()
      }
    } finally {
      page.destroy()
    }
  }

  /** The page as an SVG with its letters as outlines, from its own corner. */
  fun drawPage(index: Int): String {
    val page = checkNotNull(document) { "The PDF is closed" }.loadPage(index)
    val svg = Buffer()
    val writer = DocumentWriter(svg, "svg", "text=path")
    try {
      val bounds = page.bounds
      val device = writer.beginPage(Rect(0f, 0f, bounds.x1 - bounds.x0, bounds.y1 - bounds.y0))
      page.run(device, Matrix.Translate(-bounds.x0, -bounds.y0))
      writer.endPage()
      writer.close()
      return svg.asString()
    } finally {
      writer.destroy()
      svg.destroy()
      page.destroy()
    }
  }

  fun close() {
    document?.destroy()
    document = null
    copy.delete()
  }

  override fun sharedObjectDidRelease() = close()

  companion object {
    fun open(context: Context, uri: Uri): OpenPdf {
      // Files of other apps are streams; MuPDF has to jump back and forth in one.
      val copy = File.createTempFile("import", ".pdf", context.cacheDir)
      try {
        val sha256 = copyAndHash(context, uri, copy)
        var document: Document? = null
        // A damaged file can open and fail only when its pages are counted.
        val problem = try {
          document = Document.openDocument(copy.path)
          when {
            document.needsPassword() -> "password"
            document.countPages() == 0 -> "unreadable"
            else -> null
          }
        } catch (_: RuntimeException) {
          "unreadable"
        }
        if (problem == null) return OpenPdf(copy, sha256, document, null)
        document?.destroy()
        return failed(copy, sha256, problem)
      } catch (error: Exception) {
        copy.delete()
        throw error
      }
    }

    private fun failed(copy: File, sha256: String, problem: String): OpenPdf {
      copy.delete()
      return OpenPdf(copy, sha256, null, problem)
    }

    private fun copyAndHash(context: Context, uri: Uri, target: File): String {
      val digest = MessageDigest.getInstance("SHA-256")
      val input = context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException(uri.toString())
      DigestInputStream(input, digest).use { source -> target.outputStream().use { source.copyTo(it) } }
      return digest.digest().joinToString("") { "%02x".format(it) }
    }
  }
}
