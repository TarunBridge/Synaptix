package za.co.synaptix.app;

import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // FLAG_SECURE - keeps lab results, symptom histories and credential
        // documents out of the OS task-switcher thumbnail, and blocks
        // screenshots and screen recording of the app.
        //
        // Disabled in DEBUG builds only, so the app can be screenshotted for
        // the report, poster and demo video. Release builds are unchanged and
        // remain fully protected, so the security property still holds for
        // anything a real user would install.
        //
        // The debug check reads the manifest flag the build system already
        // sets, rather than the generated BuildConfig class. BuildConfig does
        // not exist until Gradle generates it, which makes the IDE report
        // "Cannot resolve symbol 'BuildConfig'" on a fresh clone before the
        // first sync. ApplicationInfo is part of the Android SDK, so it
        // resolves immediately and needs no buildFeatures flag.
        //
        // If product later decides trainees should be able to screenshot their
        // Edge Score, gate this per-screen rather than removing it wholesale.
        boolean debuggable =
            (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;

        if (!debuggable) {
            getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
            );
        }
    }
}
