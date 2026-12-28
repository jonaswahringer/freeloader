package com.wahringer.openedfile

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The file another app asked this one to open, through "Open with". */
class OpenedFileModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenedFile")
    Events("opened")

    OnNewIntent { intent ->
      // `take` reads the activity's intent, which Android doesn't replace by itself.
      appContext.currentActivity?.intent = intent
      if (fileOf(intent) != null) sendEvent("opened")
    }

    // On a cold start, JavaScript can ask before there is an activity. This asks again.
    OnActivityEntersForeground {
      if (appContext.currentActivity?.intent?.let(::fileOf) != null) sendEvent("opened")
    }

    /** Gives each file out once, so that it isn't opened again on the next start. */
    Function("take") {
      val activity = appContext.currentActivity
      val uri = activity?.intent?.let(::fileOf)
      if (uri != null) activity.intent = Intent(Intent.ACTION_MAIN)
      uri?.let { mapOf("uri" to it.toString(), "name" to nameOf(it)) }
    }
  }

  private fun fileOf(intent: Intent): Uri? {
    // Coming back from the list of recent apps repeats the intent of the first start.
    val fromRecents = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    return if (intent.action == Intent.ACTION_VIEW && !fromRecents) intent.data else null
  }

  /** The name the other app gives the file. If that has no ending, its type supplies one. */
  private fun nameOf(uri: Uri): String {
    val resolver = appContext.reactContext?.contentResolver
    val name = runCatching {
      resolver?.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    if ('.' in name) return name
    val ending = MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver?.getType(uri))
    return if (ending == null) name else "$name.$ending"
  }
}
