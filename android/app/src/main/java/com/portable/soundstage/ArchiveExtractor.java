package com.portable.soundstage;

import com.github.junrar.Archive;
import com.github.junrar.rarfile.FileHeader;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;

public final class ArchiveExtractor {
    private ArchiveExtractor() {}

    public static List<File> extract(File archive, File output) throws Exception {
        String name = archive.getName().toLowerCase();
        if (!output.exists()) output.mkdirs();
        if (name.endsWith(".zip")) return extractZip(archive, output);
        if (name.endsWith(".7z")) return extractSevenZip(archive, output);
        if (name.endsWith(".rar")) return extractRar(archive, output);
        throw new IllegalArgumentException("手机端支持 ZIP、RAR、7Z 压缩包。");
    }

    private static List<File> extractZip(File archive, File output) throws Exception {
        List<File> files = new ArrayList<>();
        ZipInputStream input = new ZipInputStream(new BufferedInputStream(new FileInputStream(archive)));
        ZipEntry entry;
        while ((entry = input.getNextEntry()) != null) {
            if (!entry.isDirectory() && isAudio(entry.getName())) files.add(copy(input, entry.getName(), output));
        }
        input.close();
        return files;
    }

    private static List<File> extractSevenZip(File archive, File output) throws Exception {
        List<File> files = new ArrayList<>();
        SevenZFile input = new SevenZFile(archive);
        SevenZArchiveEntry entry;
        while ((entry = input.getNextEntry()) != null) {
            if (!entry.isDirectory() && isAudio(entry.getName())) {
                File target = target(output, entry.getName());
                FileOutputStream stream = new FileOutputStream(target);
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) >= 0) stream.write(buffer, 0, count);
                stream.close();
                files.add(target);
            }
        }
        input.close();
        return files;
    }

    private static List<File> extractRar(File archive, File output) throws Exception {
        List<File> files = new ArrayList<>();
        Archive input = new Archive(archive);
        FileHeader entry;
        while ((entry = input.nextFileHeader()) != null) {
            if (!entry.isDirectory() && isAudio(entry.getFileName())) {
                File target = target(output, entry.getFileName());
                FileOutputStream stream = new FileOutputStream(target);
                input.extractFile(entry, stream);
                stream.close();
                files.add(target);
            }
        }
        input.close();
        return files;
    }

    private static File copy(InputStream input, String name, File output) throws Exception {
        File target = target(output, name);
        FileOutputStream stream = new FileOutputStream(target);
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) >= 0) stream.write(buffer, 0, count);
        stream.close();
        return target;
    }

    private static File target(File output, String name) {
        String base = new File(name == null ? "audio.bin" : name).getName();
        String safe = base.replaceAll("[^A-Za-z0-9._-]", "_");
        return new File(output, UUID.randomUUID() + "-" + safe);
    }

    private static boolean isAudio(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase();
        return lower.endsWith(".wav") || lower.endsWith(".flac") || lower.endsWith(".mp3")
            || lower.endsWith(".m4a") || lower.endsWith(".mp4") || lower.endsWith(".aac")
            || lower.endsWith(".ogg") || lower.endsWith(".opus");
    }
}
