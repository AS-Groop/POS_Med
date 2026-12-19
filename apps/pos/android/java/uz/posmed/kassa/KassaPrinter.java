package uz.posmed.kassa;

import android.Manifest;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Chek printeri bilan aloqa: ro'yxat, baytlarni yuborish, kirill matnni rasmga chizish. Chekni kodlash (ESC/POS) bu yerda EMAS —
 * u yadroda (src/core/escpos.ts), kompyuterdagi bilan bitta kod; bu sinf faqat tayyor baytlarni tanlangan printerga yetkazadi.
 *
 *   bt:<MAC>          telefon sozlamalarida juftlangan Bluetooth printer (SPP)
 *   usb:<vid>:<pid>   USB/OTG orqali ulangan printer (USB printer sinfi, 7)
 *   tcp:<ip>:<port>   ichki tarmoqdagi printer (odatda 9100-port)
 */
final class KassaPrinter {
    interface Permissions {
        /** Android 12+: Bluetooth qurilmalarini ko'rish va ulanish uchun ruxsat so'raydi. */
        void requestBluetooth();
    }

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String USB_PERMISSION = "uz.posmed.kassa.USB_PERMISSION";
    private static final Pattern BT_ID = Pattern.compile("bt:((?:[0-9A-F]{2}:){5}[0-9A-F]{2})");
    private static final Pattern USB_ID = Pattern.compile("usb:([0-9a-f]{4}):([0-9a-f]{4})");
    private static final Pattern TCP_ID = Pattern.compile("tcp:([A-Za-z0-9.-]{1,60}):(\\d{1,5})");
    private static final Pattern PRIVATE_HOST = Pattern.compile(
            "localhost|127(\\.\\d{1,3}){3}|10(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}|169\\.254(\\.\\d{1,3}){2}");

    private final Context context;
    private final Permissions permissions;

    KassaPrinter(Context context, Permissions permissions) {
        this.context = context;
        this.permissions = permissions;
    }

    /* ------------------------------------------------------------ ro'yxat */

    String list() throws JSONException {
        JSONArray devices = new JSONArray();
        String note = bluetooth(devices);
        usb(devices);
        JSONObject out = new JSONObject().put("devices", devices);
        if (note != null) out.put("note", note);
        return out.toString();
    }

    private BluetoothAdapter adapter() {
        BluetoothManager manager = (BluetoothManager) context.getSystemService(Context.BLUETOOTH_SERVICE);
        return manager == null ? null : manager.getAdapter();
    }

    private boolean bluetoothAllowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                || context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    /** Juftlangan Bluetooth qurilmalari. Quloqchin, telefon, soat kabi aniq printer bo'lmagan turlar ko'rsatilmaydi. */
    private String bluetooth(JSONArray devices) throws JSONException {
        BluetoothAdapter adapter = adapter();
        if (adapter == null) return null; // qurilmada Bluetooth yo'q
        if (!bluetoothAllowed()) {
            permissions.requestBluetooth();
            return "Bluetooth printerlarni ko'rish uchun ruxsat kerak. Ruxsat bering va «Yangilash» ni bosing";
        }
        try {
            if (!adapter.isEnabled()) return "Bluetooth o'chiq. Bluetooth printer uchun uni yoqing va «Yangilash» ni bosing";
            for (BluetoothDevice d : adapter.getBondedDevices()) {
                BluetoothClass type = d.getBluetoothClass();
                int major = type == null ? BluetoothClass.Device.Major.UNCATEGORIZED : type.getMajorDeviceClass();
                if (major == BluetoothClass.Device.Major.AUDIO_VIDEO || major == BluetoothClass.Device.Major.PHONE
                        || major == BluetoothClass.Device.Major.WEARABLE || major == BluetoothClass.Device.Major.HEALTH
                        || major == BluetoothClass.Device.Major.TOY || major == BluetoothClass.Device.Major.COMPUTER) continue;
                String name = d.getName();
                JSONObject item = new JSONObject().put("id", "bt:" + d.getAddress().toUpperCase(Locale.ROOT))
                        .put("name", name == null || name.isEmpty() ? "Bluetooth qurilma" : name)
                        .put("kind", "bluetooth").put("detail", "Bluetooth · " + d.getAddress());
                if (major == BluetoothClass.Device.Major.IMAGING) item.put("receipt", true);
                devices.put(item);
            }
        } catch (SecurityException e) {
            return "Bluetooth ruxsati berilmagan";
        }
        return null;
    }

    private static UsbInterface printerInterface(UsbDevice device) {
        for (int i = 0; i < device.getInterfaceCount(); i++) {
            UsbInterface intf = device.getInterface(i);
            if (intf.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) return intf;
        }
        return null;
    }

    private static String usbId(UsbDevice d) {
        return String.format(Locale.ROOT, "usb:%04x:%04x", d.getVendorId(), d.getProductId());
    }

    private void usb(JSONArray devices) throws JSONException {
        UsbManager manager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        if (manager == null) return;
        for (UsbDevice d : manager.getDeviceList().values()) {
            if (printerInterface(d) == null) continue;
            String name = d.getProductName();
            devices.put(new JSONObject().put("id", usbId(d)).put("name", name == null || name.isEmpty() ? "USB printer" : name)
                    .put("kind", "usb").put("detail", "USB · " + usbId(d).substring(4)).put("receipt", true));
        }
    }

    /* ------------------------------------------------------------ yuborish */

    /** Butun chekni bitta ulanishda yuboradi. Natija: null — yuborildi, aks holda kassirga ko'rsatiladigan xato. */
    String send(String printerId, String chunksJson, int pauseMs) {
        try {
            JSONArray array = new JSONArray(chunksJson);
            byte[][] chunks = new byte[array.length()][];
            for (int i = 0; i < chunks.length; i++) chunks[i] = Base64.decode(array.getString(i), Base64.DEFAULT);
            int pause = Math.max(0, Math.min(pauseMs, 500));
            Matcher m;
            if ((m = BT_ID.matcher(printerId)).matches()) return sendBluetooth(m.group(1), chunks, pause);
            if ((m = USB_ID.matcher(printerId)).matches()) return sendUsb(printerId, chunks, pause);
            if ((m = TCP_ID.matcher(printerId)).matches()) return sendTcp(m.group(1), Integer.parseInt(m.group(2)), chunks, pause);
            return "Printer turi noma'lum";
        } catch (SecurityException e) {
            return "Printerga ruxsat berilmagan";
        } catch (Exception e) {
            String why = e.getMessage();
            return "Printerga yuborib bo'lmadi" + (why == null || why.isEmpty() ? "" : ": " + why);
        }
    }

    private static void write(OutputStream out, byte[][] chunks, int pause) throws IOException, InterruptedException {
        for (int i = 0; i < chunks.length; i++) {
            if (i > 0 && pause > 0) Thread.sleep(pause); // printer buferi to'lib ketmasin (rasm bo'laklari)
            out.write(chunks[i]);
            out.flush();
        }
    }

    private String sendBluetooth(String mac, byte[][] chunks, int pause) throws Exception {
        BluetoothAdapter adapter = adapter();
        if (adapter == null) return "Bu qurilmada Bluetooth yo'q";
        if (!bluetoothAllowed()) {
            permissions.requestBluetooth();
            return "Bluetooth ruxsati kerak: ruxsat bering va qayta chop eting";
        }
        if (!adapter.isEnabled()) return "Bluetooth o'chiq: yoqing va qayta chop eting";
        BluetoothDevice device = adapter.getRemoteDevice(mac);
        if (device.getBondState() != BluetoothDevice.BOND_BONDED) return "Printer telefon bilan juftlanmagan: telefon sozlamalarida Bluetooth orqali juftlang";
        try {
            adapter.cancelDiscovery(); // qidiruv ulanishni sekinlashtiradi
        } catch (SecurityException ignored) {
            // BLUETOOTH_SCAN ruxsati yo'q - qidiruvni biz boshlamaganmiz, davom etamiz
        }
        BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SPP);
        try {
            try {
                socket.connect();
            } catch (IOException first) {
                // Ba'zi arzon printerlar faqat himoyasiz SPP ulanishini qabul qiladi.
                socket.close();
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP);
                socket.connect();
            }
            write(socket.getOutputStream(), chunks, pause);
            Thread.sleep(400); // oxirgi baytlar printerga yetib borsin (yopish ularni uzib qo'yishi mumkin)
            return null;
        } catch (IOException e) {
            return "Bluetooth printerga ulanib bo'lmadi: printer yoqilganini va yaqinligini tekshiring";
        } finally {
            socket.close();
        }
    }

    private String sendUsb(String id, byte[][] chunks, int pause) throws InterruptedException {
        UsbManager manager = (UsbManager) context.getSystemService(Context.USB_SERVICE);
        if (manager == null) return "Bu qurilmada USB printer qo'llab-quvvatlanmaydi";
        UsbDevice device = null;
        for (UsbDevice d : manager.getDeviceList().values()) {
            if (usbId(d).equals(id) && printerInterface(d) != null) device = d;
        }
        if (device == null) return "USB printer ulanmagan: kabelni tekshiring";
        if (!manager.hasPermission(device)) {
            Intent intent = new Intent(USB_PERMISSION).setPackage(context.getPackageName());
            manager.requestPermission(device, PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE));
            return "USB printerga ruxsat so'raldi: ruxsat bering va qayta chop eting";
        }
        UsbInterface intf = printerInterface(device);
        UsbEndpoint out = null;
        for (int i = 0; i < intf.getEndpointCount(); i++) {
            UsbEndpoint e = intf.getEndpoint(i);
            if (e.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && e.getDirection() == UsbConstants.USB_DIR_OUT) out = e;
        }
        if (out == null) return "USB printer ma'lumot qabul qilmaydi";
        UsbDeviceConnection connection = manager.openDevice(device);
        if (connection == null) return "USB printerni ochib bo'lmadi";
        try {
            if (!connection.claimInterface(intf, true)) return "USB printer band";
            for (int i = 0; i < chunks.length; i++) {
                if (i > 0 && pause > 0) Thread.sleep(pause);
                byte[] data = chunks[i];
                for (int offset = 0; offset < data.length; ) {
                    int sent = connection.bulkTransfer(out, data, offset, Math.min(4096, data.length - offset), 5000);
                    if (sent <= 0) return "USB printer javob bermadi (qog'oz va qopqoqni tekshiring)";
                    offset += sent;
                }
            }
            return null;
        } finally {
            connection.releaseInterface(intf);
            connection.close();
        }
    }

    private static String sendTcp(String host, int port, byte[][] chunks, int pause) throws InterruptedException {
        if (port < 1 || port > 65535 || !PRIVATE_HOST.matcher(host).matches()) return "Tarmoq printeri manzili ichki tarmoqda bo'lishi kerak";
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 5000);
            socket.setSoTimeout(8000);
            write(socket.getOutputStream(), chunks, pause);
            return null;
        } catch (IOException e) {
            return "Tarmoq printeri " + host + ":" + port + " javob bermadi (manzil va Wi-Fi ni tekshiring)";
        }
    }

    /* ------------------------------------------------------------ kirill matn → rasm */

    /**
     * Matnni bir bitli rasmga chizadi: har bir belgi o'z katagida (ustunlar siljimaydi). Natija: "<qator baytlari> <balandlik> <base64>",
     * 1 = qora nuqta. Printerning kod sahifasiga bog'liq emas - o'zbek kirill harflari (қ, ғ, ҳ, ў) ham chiqadi.
     */
    static String render(String text, int widthDots, int cols) {
        if (widthDots < 8 || widthDots > 1024 || widthDots % 8 != 0 || cols < 8 || cols > 96 || text.length() > 60_000) return "";
        String[] lines = text.replace("\r", "").split("\n", -1);
        float cell = (float) widthDots / cols;
        Paint paint = new Paint();
        paint.setAntiAlias(false);
        paint.setColor(Color.BLACK);
        paint.setTypeface(Typeface.create(Typeface.MONOSPACE, Typeface.BOLD));
        float size = cell * 2.2f;
        paint.setTextSize(size);
        while (size > 6f && paint.measureText("0") > cell) {
            size -= 0.25f;
            paint.setTextSize(size);
        }
        Paint.FontMetrics fm = paint.getFontMetrics();
        int lineHeight = (int) Math.ceil(fm.descent - fm.ascent) + 1;
        int height = Math.max(lineHeight, lines.length * lineHeight);
        if ((long) height * widthDots > 12_000_000L) return ""; // juda uzun chek - matn rejimiga qaytiladi
        Bitmap bitmap = Bitmap.createBitmap(widthDots, height, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(bitmap);
            canvas.drawColor(Color.WHITE);
            for (int i = 0; i < lines.length; i++) {
                String line = lines[i];
                float baseline = i * lineHeight - fm.ascent;
                int column = 0;
                for (int at = 0; at < line.length() && column < cols; column++) {
                    int next = line.offsetByCodePoints(at, 1);
                    if (line.charAt(at) != ' ') canvas.drawText(line, at, next, Math.round(column * cell), baseline, paint);
                    at = next;
                }
            }
            int widthBytes = widthDots / 8;
            byte[] bits = new byte[widthBytes * height];
            int[] row = new int[widthDots];
            for (int y = 0; y < height; y++) {
                bitmap.getPixels(row, 0, widthDots, 0, y, widthDots, 1);
                for (int x = 0; x < widthDots; x++) {
                    int p = row[x];
                    if (Color.red(p) + Color.green(p) + Color.blue(p) < 384) bits[y * widthBytes + (x >> 3)] |= (byte) (0x80 >> (x & 7));
                }
            }
            return widthBytes + " " + height + " " + Base64.encodeToString(bits, Base64.NO_WRAP);
        } finally {
            bitmap.recycle();
        }
    }
}
