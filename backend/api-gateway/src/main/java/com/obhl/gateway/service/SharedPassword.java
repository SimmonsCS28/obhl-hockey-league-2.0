package com.obhl.gateway.service;

/**
 * The first password Generate Users used to give everybody. It is in this public repository, so
 * anyone could sign in to an account whose owner never changed it. Nobody can sign in with it or
 * choose it anymore; a link from Forgot Password lets them set their own.
 */
public final class SharedPassword {
    private static final String VALUE = "Welcome1!";

    public static final String CANNOT_SIGN_IN =
            "That first password doesn't work anymore. Choose \"Forgot Password?\" and we'll email you a link to set your own.";

    private SharedPassword() {}

    public static boolean is(String password) {
        return VALUE.equals(password);
    }

    /** Every place that stores a password somebody typed calls this first. */
    public static void refuse(String newPassword) {
        if (is(newPassword)) {
            throw new RuntimeException("Too many people know that password. Choose a different one.");
        }
    }
}
