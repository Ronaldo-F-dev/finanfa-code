import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../core/api/finanfa_api_client.dart';
import '../core/server_connection.dart';
import '../state/language_provider.dart';
import '../theme.dart';

/// Scans the QR code the web client's Settings -> Devices panel shows
/// (see packages/web-client/src/components/SettingsModal.tsx's
/// `startPairing`) — it encodes that server's own origin plus the
/// single-use code as a `?pair=<code>` query param, e.g.
/// `https://my-tunnel.example.com/?pair=A1B2C3D4`. Parsing it out of the
/// QR means the user never types a URL *or* a code by hand for this flow.
///
/// Pops with a [ServerConnection] (base URL + the fresh session token) on
/// success, so the caller (ConnectScreen) only has to persist it — same
/// as what `_connect()` already does after a manual login.
class QrPairingScreen extends ConsumerStatefulWidget {
  const QrPairingScreen({super.key});
  @override
  ConsumerState<QrPairingScreen> createState() => _QrPairingScreenState();
}

class _QrPairingScreenState extends ConsumerState<QrPairingScreen> {
  final _controller = MobileScannerController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  /// Null if [raw] doesn't look like a pairing QR at all (some other QR
  /// code entirely) — the base URL is whatever scheme+host+port the QR
  /// itself encodes, dropping its path/query, so this never depends on
  /// anything the user typed.
  ({String baseUrl, String code})? _parse(String raw) {
    final uri = Uri.tryParse(raw);
    if (uri == null || !uri.hasScheme || !uri.hasAuthority) return null;
    final code = uri.queryParameters['pair'];
    if (code == null || code.isEmpty) return null;
    final baseUrl = uri.replace(path: '', query: '').toString();
    return (baseUrl: baseUrl, code: code);
  }

  Future<void> _onDetect(BarcodeCapture capture) async {
    if (_busy) return;
    final raw = capture.barcodes.firstOrNull?.rawValue;
    if (raw == null) return;
    final parsed = _parse(raw);
    if (parsed == null) {
      setState(() => _error = t(ref, 'qrPairing.invalidQr'));
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    await _controller.stop();
    try {
      final connection = ServerConnection(baseUrl: parsed.baseUrl);
      final result = await FinanfaApiClient(
        connection,
      ).claimPairing(parsed.code);
      if (mounted) {
        Navigator.of(
          context,
        ).pop(connection.copyWith(token: result.token));
      }
    } on FinanfaApiException catch (e) {
      setState(() {
        _error = e.message;
        _busy = false;
      });
      await _controller.start();
    } catch (_) {
      setState(() {
        _error = t(ref, 'connect.unreachable');
        _busy = false;
      });
      await _controller.start();
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Scaffold(
      appBar: AppBar(title: Text(t(ref, 'qrPairing.title'))),
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(controller: _controller, onDetect: _onDetect),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              padding: const EdgeInsets.all(FinanfaSpace.lg),
              color: Colors.black54,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    t(ref, 'qrPairing.hint'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: FinanfaSpace.sm),
                    Text(
                      _error!,
                      textAlign: TextAlign.center,
                      style: TextStyle(color: c.danger),
                    ),
                  ],
                  if (_busy) ...[
                    const SizedBox(height: FinanfaSpace.sm),
                    const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
