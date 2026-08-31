package com.ada.palomagest.com;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // Plugin nativo de auto-actualización (GitHub Releases)
    registerPlugin(ApkUpdaterPlugin.class);
  }
}
