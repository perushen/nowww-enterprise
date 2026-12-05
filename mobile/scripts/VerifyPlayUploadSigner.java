import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import java.util.jar.JarFile;

/** Read every payload entry so the JDK actually validates its JAR signature. */
class VerifyPlayUploadSigner {
    private static boolean signatureMetadata(String name) {
        String upper = name.toUpperCase(Locale.ROOT);
        if (!upper.startsWith("META-INF/")) return false;
        String child = upper.substring("META-INF/".length());
        return !child.contains("/") && (child.equals("MANIFEST.MF") || child.startsWith("SIG-")
            || child.endsWith(".SF") || child.endsWith(".RSA") || child.endsWith(".DSA")
            || child.endsWith(".EC"));
    }

    public static void main(String[] args) {
        try (JarFile bundle = new JarFile(args[0], true)) {
            Set<String> names = new HashSet<>();
            boolean embeddedJs = false;
            int signedEntries = 0;
            var entries = bundle.entries();
            while (entries.hasMoreElements()) {
                var entry = entries.nextElement();
                String name = entry.getName();
                if (!names.add(name)) throw new IllegalArgumentException();
                if (entry.isDirectory() || signatureMetadata(name)) continue;
                try (InputStream stream = bundle.getInputStream(entry)) {
                    stream.transferTo(OutputStream.nullOutputStream());
                }
                var signers = entry.getCodeSigners();
                if (signers == null || signers.length != 1) throw new IllegalArgumentException();
                byte[] cert = signers[0].getSignerCertPath().getCertificates().get(0).getEncoded();
                String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert));
                if (!digest.equalsIgnoreCase(args[1])) throw new IllegalArgumentException();
                signedEntries++;
                if (name.equals("base/assets/index.android.bundle") && entry.getSize() > 100_000) {
                    embeddedJs = true;
                }
            }
            if (signedEntries == 0 || !embeddedJs) throw new IllegalArgumentException();
            System.out.println("Verified signed payload and embedded JS");
        } catch (Exception failure) {
            // Never reveal paths, certificate subjects, or upstream tool data.
            System.err.println("Upload signing or embedded asset verification failed.");
            System.exit(1);
        }
    }
}
