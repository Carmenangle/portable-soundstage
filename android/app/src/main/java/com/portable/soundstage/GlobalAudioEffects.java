package com.portable.soundstage;

import android.media.audiofx.DynamicsProcessing;
import android.media.audiofx.Virtualizer;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

public final class GlobalAudioEffects {
    private static final int BAND_COUNT = 12;
    private static final int[] EQ_FREQUENCIES = {30, 60, 180, 450, 800, 1000, 1500, 3000, 4000, 6000, 8000, 15000};
    private static final int[] BALANCE_FREQUENCIES = {250, 500, 1000, 2000, 4000, 8000};
    private static DynamicsProcessing dynamics;
    private static Virtualizer virtualizer;
    private static boolean requested;
    private static String error = "";

    private GlobalAudioEffects() {}

    public static synchronized JSONObject status() {
        JSONObject result = new JSONObject();
        try {
            result.put("installed", Build.VERSION.SDK_INT >= 28);
            result.put("mobileSupported", Build.VERSION.SDK_INT >= 28);
            result.put("connected", requested && dynamics != null);
            result.put("reason", error);
        } catch (Exception ignored) {
        }
        return result;
    }

    public static synchronized JSONObject enable(JSONObject payload) {
        requested = true;
        try {
            if (Build.VERSION.SDK_INT < 28) throw new UnsupportedOperationException("需要 Android 9 或更高版本");
            if (dynamics == null) createEffects();
            apply(payload);
            error = "";
        } catch (Exception exception) {
            error = exception.getMessage() == null ? exception.getClass().getSimpleName() : exception.getMessage();
            release();
        }
        return status();
    }

    public static synchronized JSONObject apply(JSONObject payload) {
        try {
            if (dynamics == null) return status();
            JSONObject profile = payload == null ? null : payload.optJSONObject("profile");
            JSONArray eq = profile == null ? null : profile.optJSONArray("eq");
            JSONArray balance = payload == null ? null : payload.optJSONArray("balance");
            for (int channel = 0; channel < 2; channel++) {
                for (int index = 0; index < BAND_COUNT; index++) {
                    double globalGain = eq != null && index < eq.length()
                        ? eq.optJSONObject(index).optDouble("gain", 0) : 0;
                    double balanceGain = interpolateBalance(balance, EQ_FREQUENCIES[index]);
                    double gain = channel == 0 ? globalGain + balanceGain : globalGain - balanceGain;
                    dynamics.setPreEqBandByChannelIndex(channel, index,
                        new DynamicsProcessing.EqBand(true, EQ_FREQUENCIES[index], (float) gain));
                }
            }
            JSONObject spatial = profile == null ? null : profile.optJSONObject("spatial");
            double amount = profile == null ? 0 : profile.optDouble("amount", 0);
            if (spatial != null) {
                amount = Math.max(amount, Math.abs(spatial.optDouble("width", 0)));
                amount = Math.max(amount, spatial.optDouble("room", 0));
                amount = Math.max(amount, spatial.optDouble("crossfeed", 0));
            }
            if (virtualizer != null && virtualizer.getStrengthSupported()) {
                short strength = (short) Math.max(0, Math.min(1000, Math.round(amount * 700)));
                virtualizer.setStrength(strength);
                virtualizer.setEnabled(strength > 0);
            }
        } catch (Exception exception) {
            error = exception.getMessage() == null ? exception.getClass().getSimpleName() : exception.getMessage();
        }
        return status();
    }

    public static synchronized JSONObject disable() {
        requested = false;
        release();
        return status();
    }

    private static void createEffects() {
        DynamicsProcessing.Config.Builder builder = new DynamicsProcessing.Config.Builder(
            DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
            2, true, BAND_COUNT, false, 0, false, 0, true);
        builder.setAllChannelsTo(new DynamicsProcessing.Channel(0, true, BAND_COUNT, false, 0, false, 0, true));
        dynamics = new DynamicsProcessing(1000, 0, builder.build());
        dynamics.setEnabled(true);
        try {
            virtualizer = new Virtualizer(1000, 0);
        } catch (Exception ignored) {
            virtualizer = null;
        }
    }

    private static void release() {
        if (virtualizer != null) {
            try { virtualizer.setEnabled(false); } catch (Exception ignored) {}
            try { virtualizer.release(); } catch (Exception ignored) {}
            virtualizer = null;
        }
        if (dynamics != null) {
            try { dynamics.setEnabled(false); } catch (Exception ignored) {}
            try { dynamics.release(); } catch (Exception ignored) {}
            dynamics = null;
        }
    }

    private static double interpolateBalance(JSONArray values, int frequency) {
        if (values == null || values.length() == 0) return 0;
        if (frequency <= BALANCE_FREQUENCIES[0]) return values.optDouble(0, 0) / 6.0 / 2.0;
        for (int index = 1; index < BALANCE_FREQUENCIES.length; index++) {
            if (frequency <= BALANCE_FREQUENCIES[index]) {
                double left = values.optDouble(index - 1, 0) / 6.0 / 2.0;
                double right = values.optDouble(index, 0) / 6.0 / 2.0;
                double ratio = (frequency - BALANCE_FREQUENCIES[index - 1])
                    / (double) (BALANCE_FREQUENCIES[index] - BALANCE_FREQUENCIES[index - 1]);
                return left + (right - left) * ratio;
            }
        }
        return values.optDouble(values.length() - 1, 0) / 6.0 / 2.0;
    }
}
