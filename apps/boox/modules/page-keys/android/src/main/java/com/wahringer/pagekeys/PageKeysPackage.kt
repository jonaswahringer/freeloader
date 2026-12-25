package com.wahringer.pagekeys

import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

class PageKeysPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context?): List<ReactActivityHandler> = listOf(
    object : ReactActivityHandler {
      override fun onKeyDown(keyCode: Int, event: KeyEvent?) = PageKeys.keyDown(keyCode, event)
      override fun onKeyUp(keyCode: Int, event: KeyEvent?) = PageKeys.keyUp(keyCode)
    },
  )
}
