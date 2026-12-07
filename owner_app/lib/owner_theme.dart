import 'package:flutter/material.dart';

const String ownerBrandName = 'Parth Vastra';
const String ownerBrandLogoAsset = 'assets/pv_icon.png';

abstract final class OwnerColors {
  static const bg = Color(0xFFF7F5F1);
  static const surface = Color(0xFFFFFFFF);
  static const ink = Color(0xFF201B21);
  static const muted = Color(0xFF625B64);
  static const border = Color(0xFFDED8DE);
  static const primary = Color(0xFF542842);
  static const onPrimary = Color(0xFFFFFFFF);
  static const success = Color(0xFF236647);
  static const error = Color(0xFFA32935);
}

abstract final class OwnerSpace {
  static const double s4 = 4;
  static const double s8 = 8;
  static const double s12 = 12;
  static const double s16 = 16;
  static const double s24 = 24;
  static const double s32 = 32;
  static const double s48 = 48;
}

abstract final class OwnerRadius {
  static const double control = 12;
  static const double card = 18;
}

class ParthVastraBrand extends StatelessWidget {
  const ParthVastraBrand({super.key, this.fontSize = 20});

  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(
      fontFamily: 'Roboto',
      fontSize: fontSize,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.3,
      color: OwnerColors.primary,
    );

    if (ownerBrandLogoAsset.isNotEmpty) {
      final badgeSize = fontSize + 8;
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(
            label: '$ownerBrandName logo',
            child: ClipRRect(
              borderRadius: BorderRadius.circular(badgeSize * 0.22),
              child: Image.asset(
                ownerBrandLogoAsset,
                width: badgeSize,
                height: badgeSize,
                fit: BoxFit.cover,
                excludeFromSemantics: true,
              ),
            ),
          ),
          const SizedBox(width: OwnerSpace.s8),
          Flexible(child: Text(ownerBrandName, style: style)),
        ],
      );
    }

    return Text(ownerBrandName, style: style);
  }
}

class GoogleGMark extends StatelessWidget {
  const GoogleGMark({super.key, this.size = 20});

  final double size;

  @override
  Widget build(BuildContext context) => Semantics(
    excludeSemantics: true,
    child: CustomPaint(size: Size.square(size), painter: _GoogleGMarkPainter()),
  );
}

class _GoogleGMarkPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 24.0, size.height / 24.0);

    final blue = Paint()..color = const Color(0xFF4285F4);
    final green = Paint()..color = const Color(0xFF34A853);
    final yellow = Paint()..color = const Color(0xFFFBBC05);
    final red = Paint()..color = const Color(0xFFEA4335);

    final bluePath = Path()
      ..moveTo(22.56, 12.25)
      ..cubicTo(22.56, 11.47, 22.49, 10.72, 22.36, 10.0)
      ..lineTo(12.0, 10.0)
      ..lineTo(12.0, 14.26)
      ..lineTo(17.92, 14.26)
      ..cubicTo(17.66, 15.63, 16.88, 16.79, 15.71, 17.57)
      ..lineTo(15.71, 20.34)
      ..lineTo(19.28, 20.34)
      ..cubicTo(21.36, 18.42, 22.56, 15.6, 22.56, 12.25)
      ..close();

    final greenPath = Path()
      ..moveTo(12.0, 23.0)
      ..cubicTo(14.97, 23.0, 17.46, 22.02, 19.28, 20.34)
      ..lineTo(15.71, 17.57)
      ..cubicTo(14.73, 18.23, 13.48, 18.63, 12.0, 18.63)
      ..cubicTo(9.14, 18.63, 6.71, 16.7, 5.84, 14.1)
      ..lineTo(2.18, 14.1)
      ..lineTo(2.18, 16.94)
      ..cubicTo(3.99, 20.53, 7.7, 23.0, 12.0, 23.0)
      ..close();

    final yellowPath = Path()
      ..moveTo(5.84, 14.09)
      ..cubicTo(5.62, 13.43, 5.49, 12.73, 5.49, 12.0)
      ..cubicTo(5.49, 11.27, 5.62, 10.57, 5.84, 9.91)
      ..lineTo(5.84, 7.07)
      ..lineTo(2.18, 7.07)
      ..cubicTo(1.43, 8.55, 1.0, 10.22, 1.0, 12.0)
      ..cubicTo(1.0, 13.78, 1.43, 15.45, 2.18, 16.93)
      ..lineTo(5.03, 14.71)
      ..lineTo(5.84, 14.09)
      ..close();

    final redPath = Path()
      ..moveTo(12.0, 5.38)
      ..cubicTo(13.62, 5.38, 15.06, 5.94, 16.21, 7.02)
      ..lineTo(19.36, 3.87)
      ..cubicTo(17.45, 2.09, 14.97, 1.0, 12.0, 1.0)
      ..cubicTo(7.7, 1.0, 3.99, 3.47, 2.18, 7.07)
      ..lineTo(5.84, 9.91)
      ..cubicTo(6.71, 7.31, 9.14, 5.38, 12.0, 5.38)
      ..close();

    canvas.drawPath(bluePath, blue);
    canvas.drawPath(greenPath, green);
    canvas.drawPath(yellowPath, yellow);
    canvas.drawPath(redPath, red);
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

ThemeData buildOwnerTheme() {
  const scheme = ColorScheme.light(
    primary: OwnerColors.primary,
    onPrimary: OwnerColors.onPrimary,
    secondary: OwnerColors.primary,
    onSecondary: OwnerColors.onPrimary,
    surface: OwnerColors.surface,
    onSurface: OwnerColors.ink,
    surfaceContainerLowest: OwnerColors.surface,
    surfaceContainerLow: OwnerColors.bg,
    surfaceContainer: OwnerColors.bg,
    outline: OwnerColors.border,
    outlineVariant: OwnerColors.border,
    error: OwnerColors.error,
    onError: OwnerColors.onPrimary,
  );
  final controlRadius = BorderRadius.circular(OwnerRadius.control);
  final cardRadius = BorderRadius.circular(OwnerRadius.card);

  return ThemeData(
    useMaterial3: true,
    fontFamily: 'Roboto',
    colorScheme: scheme,
    scaffoldBackgroundColor: OwnerColors.bg,
    dividerColor: OwnerColors.border,
    appBarTheme: const AppBarTheme(
      backgroundColor: OwnerColors.bg,
      foregroundColor: OwnerColors.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
      titleSpacing: OwnerSpace.s24,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: OwnerColors.primary,
        foregroundColor: OwnerColors.onPrimary,
        minimumSize: const Size(double.infinity, 48),
        padding: const EdgeInsets.symmetric(
          horizontal: OwnerSpace.s16,
          vertical: 14,
        ),
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: controlRadius),
        textStyle: const TextStyle(
          fontFamily: 'Roboto',
          fontSize: 16,
          fontWeight: FontWeight.w500,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        backgroundColor: OwnerColors.surface,
        foregroundColor: OwnerColors.primary,
        minimumSize: const Size(double.infinity, 48),
        padding: const EdgeInsets.symmetric(
          horizontal: OwnerSpace.s16,
          vertical: 14,
        ),
        side: const BorderSide(color: OwnerColors.border),
        shape: RoundedRectangleBorder(borderRadius: controlRadius),
        textStyle: const TextStyle(
          fontFamily: 'Roboto',
          fontSize: 15,
          fontWeight: FontWeight.w500,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: OwnerColors.primary,
        minimumSize: const Size(48, 48),
        shape: RoundedRectangleBorder(borderRadius: controlRadius),
        textStyle: const TextStyle(
          fontFamily: 'Roboto',
          fontSize: 14,
          fontWeight: FontWeight.w500,
        ),
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(
        minimumSize: const Size(48, 48),
        foregroundColor: OwnerColors.ink,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: OwnerColors.surface,
      labelStyle: const TextStyle(color: OwnerColors.muted),
      hintStyle: const TextStyle(color: OwnerColors.muted),
      contentPadding: const EdgeInsets.symmetric(
        horizontal: OwnerSpace.s16,
        vertical: OwnerSpace.s16,
      ),
      border: OutlineInputBorder(
        borderRadius: controlRadius,
        borderSide: const BorderSide(color: OwnerColors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: controlRadius,
        borderSide: const BorderSide(color: OwnerColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: controlRadius,
        borderSide: const BorderSide(color: OwnerColors.primary, width: 2),
      ),
      disabledBorder: OutlineInputBorder(
        borderRadius: controlRadius,
        borderSide: const BorderSide(color: OwnerColors.border),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: OwnerColors.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: cardRadius,
        side: const BorderSide(color: OwnerColors.border),
      ),
    ),
  );
}
