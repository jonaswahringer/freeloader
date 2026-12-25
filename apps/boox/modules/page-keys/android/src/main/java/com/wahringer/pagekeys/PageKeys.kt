package com.wahringer.pagekeys

import android.view.KeyEvent

/**
 * Passes page keys from the activity, which receives them, to the module, which
 * reports them. Boox devices send either page keys or volume keys, depending on
 * a setting per app, so both are understood.
 */
internal object PageKeys {
  var onTurn: ((direction: String) -> Unit)? = null

  /** True when the key was used here and must not reach the system. */
  fun keyDown(keyCode: Int, event: KeyEvent?): Boolean {
    val direction = directionOf(keyCode) ?: return false
    val turn = onTurn ?: return false
    // A held key repeats faster than an e-ink screen can follow.
    if (event == null || event.repeatCount == 0) turn(direction)
    return true
  }

  fun keyUp(keyCode: Int): Boolean = onTurn != null && directionOf(keyCode) != null

  private fun directionOf(keyCode: Int): String? = when (keyCode) {
    KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT -> "forward"
    KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_DPAD_LEFT -> "back"
    else -> null
  }
}
