package com.wahringer.pagekeys

import android.view.ViewGroup
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PageKeysModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PageKeys")
    Events("turn")
    OnStartObserving {
      PageKeys.onTurn = { direction -> sendEvent("turn", mapOf("direction" to direction)) }
      setKeyboardFocus(allowed = false)
    }
    OnStopObserving {
      PageKeys.onTurn = null
      setKeyboardFocus(allowed = true)
    }
    OnDestroy { PageKeys.onTurn = null }
  }

  /**
   * After a tap, Android uses the first page key to give some view the keyboard
   * focus, and shades it. The key would be lost, so nothing may take the focus.
   * Screen readers have a focus of their own, which this leaves alone.
   */
  private fun setKeyboardFocus(allowed: Boolean) {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      activity.findViewById<ViewGroup>(android.R.id.content)?.descendantFocusability =
        if (allowed) ViewGroup.FOCUS_BEFORE_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
    }
  }
}
