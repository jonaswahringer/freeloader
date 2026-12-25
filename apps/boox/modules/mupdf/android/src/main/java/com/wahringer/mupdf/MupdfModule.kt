package com.wahringer.mupdf

import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Opens PDFs with MuPDF. What a page means is decided in the core, not here. */
class MupdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Mupdf")

    AsyncFunction("open") { uri: String -> open(uri) }

    Class(OpenPdf::class) {
      // Expo insists on a constructor. `open` does the same without blocking the screen.
      Constructor { uri: String -> open(uri) }
      Property("problem") { pdf: OpenPdf -> pdf.problem }
      Property("sha256") { pdf: OpenPdf -> pdf.sha256 }
      Property("pageCount") { pdf: OpenPdf -> pdf.pageCount }
      Property("title") { pdf: OpenPdf -> pdf.title }
      Property("author") { pdf: OpenPdf -> pdf.author }
      AsyncFunction("readPage") { pdf: OpenPdf, index: Int -> pdf.readPage(index) }
      AsyncFunction("drawPage") { pdf: OpenPdf, index: Int -> pdf.drawPage(index) }
      Function("close") { pdf: OpenPdf -> pdf.close() }
    }
  }

  private fun open(uri: String): OpenPdf {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    return OpenPdf.open(context, Uri.parse(uri))
  }
}
