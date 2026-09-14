package za.co.synaptix.app;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // FLAG_SECURE — keeps lab results, symptom histories and credential
        // documents out of the OS task-switcher thumbnail, and blocks
        // screenshots and screen recording of the app.
        //
        // Disabled in DEBUG builds only, so the app can be screenshotted for
        // the report, poster and demo video. Release builds are unchanged and
        // remain fully protected, so the security property still holds for
        // anything a real user would install.
        //
        // If product later decides trainees should be able to screenshot their
        // Edge Score, gate this per-screen rather than removing it wholesale.
        if (!BuildConfig.DEBUG) {
            getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
            );
        }
    }
}
