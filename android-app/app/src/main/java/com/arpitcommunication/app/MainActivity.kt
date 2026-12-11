package com.arpitcommunication.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val website = Uri.parse("https://arpit-communication.pages.dev/")
        val customTab = CustomTabsIntent.Builder()
            .setShowTitle(true)
            .setToolbarColor(ContextCompat.getColor(this, android.R.color.holo_blue_dark))
            .build()

        try {
            customTab.launchUrl(this, website)
        } catch (_: Exception) {
            startActivity(Intent(Intent.ACTION_VIEW, website))
        }
        finish()
    }
}
