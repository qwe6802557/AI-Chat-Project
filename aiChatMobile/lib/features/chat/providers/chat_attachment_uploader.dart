import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart' show Uint8List, kIsWeb;
import 'package:uuid/uuid.dart';
import '../data/file_upload_repository.dart';
import '../domain/file_attachment_model.dart';

/// 聊天附件选择类型
enum ChatAttachmentKind {
  image,
  document,
}

/// 附件选取结果（包含待上传条目与超限提示）
class PickedAttachmentsResult {
  final List<AttachmentItem> items;
  final String? warningMessage;

  const PickedAttachmentsResult({
    this.items = const [],
    this.warningMessage,
  });
}

/// 聊天图片与文档统一选取、校验与上传结果合并协作者
class ChatAttachmentUploader {
  static const int maxAttachmentCount = 4;
  static const int maxFileSizeBytes = 10 * 1024 * 1024;
  static const Uuid _uuid = Uuid();

  static const List<String> allowedDocumentExtensions = [
    'pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'xml',
    'yaml', 'yml', 'log', 'ts', 'tsx', 'js', 'jsx', 'vue', 'py',
    'dart', 'java', 'go', 'rs', 'c', 'cpp', 'h', 'sql', 'sh',
    'html', 'css', 'scss', 'env',
  ];

  /// 唤起系统文件选择器并构造处于 uploading 状态的附件条目
  static Future<PickedAttachmentsResult> pickAttachments({
    required ChatAttachmentKind kind,
    required int currentCount,
  }) async {
    final isImage = kind == ChatAttachmentKind.image;
    final label = isImage ? '图片' : '文档';

    final result = await FilePicker.platform.pickFiles(
      type: isImage ? FileType.image : FileType.custom,
      allowMultiple: true,
      allowedExtensions: isImage ? null : allowedDocumentExtensions,
      withData: true,
    );
    if (result == null || result.files.isEmpty) {
      return const PickedAttachmentsResult();
    }

    String? warningMessage;
    final validFiles = <PlatformFile>[];
    for (final file in result.files) {
      if (file.size > maxFileSizeBytes) {
        warningMessage = '$label ${file.name} 超过 10MB 限制';
        continue;
      }
      validFiles.add(file);
    }

    final availableSlots = maxAttachmentCount - currentCount;
    final filesToUpload = validFiles.take(availableSlots).toList();
    if (filesToUpload.isEmpty) {
      return PickedAttachmentsResult(warningMessage: warningMessage);
    }

    final items = <AttachmentItem>[];
    for (final file in filesToUpload) {
      Uint8List? fileBytes = file.bytes;
      String? filePath;
      if (!kIsWeb) {
        filePath = file.path;
        if (fileBytes == null && filePath != null) {
          fileBytes = await File(filePath).readAsBytes();
        }
      }

      items.add(
        AttachmentItem(
          id: _uuid.v4(),
          localPath: filePath,
          bytes: fileBytes,
          name: file.name,
          sizeBytes: file.size,
          isImage: isImage,
          status: AttachmentUploadStatus.uploading,
        ),
      );
    }

    return PickedAttachmentsResult(
      items: items,
      warningMessage: warningMessage,
    );
  }

  /// 调用仓储接口批量上传附件并校验服务端返回非空
  static Future<List<UploadedImageResult>> uploadBatch({
    required FileUploadRepository repository,
    required List<AttachmentItem> batch,
    required ChatAttachmentKind kind,
  }) async {
    final payloads = batch
        .map(
          (item) => UploadFileInput(
            name: item.name,
            bytes: item.bytes,
            filePath: item.localPath,
          ),
        )
        .toList();

    final results = await repository.uploadImages(payloads);
    if (results.isEmpty) {
      final emptyMsg = kind == ChatAttachmentKind.image
          ? '服务器未返回有效上传数据'
          : '服务器未返回有效文档解析数据';
      throw Exception(emptyMsg);
    }
    return results;
  }

  /// 将服务端返回元数据合并至待发附件列表
  static List<AttachmentItem> applyUploadSuccess({
    required List<AttachmentItem> currentList,
    required List<AttachmentItem> batch,
    required List<UploadedImageResult> results,
    required ChatAttachmentKind kind,
  }) {
    final isDocument = kind == ChatAttachmentKind.document;
    final updated = List<AttachmentItem>.from(currentList);
    for (var i = 0; i < batch.length && i < results.length; i++) {
      final targetIndex = updated.indexWhere((item) => item.id == batch[i].id);
      if (targetIndex != -1) {
        updated[targetIndex] = updated[targetIndex].copyWith(
          serverFileId: results[i].id,
          serverUrl: results[i].url,
          mimeType: results[i].mime,
          charCount: isDocument ? results[i].charCount : null,
          textContent: isDocument ? results[i].extractedText : null,
          status: AttachmentUploadStatus.success,
        );
      }
    }
    return updated;
  }

  /// 将本次上传失败批次标记为 error 状态
  static List<AttachmentItem> applyUploadFailure({
    required List<AttachmentItem> currentList,
    required List<AttachmentItem> batch,
    required String errorMessage,
  }) {
    final batchIds = batch.map((item) => item.id).toSet();
    return currentList.map((item) {
      if (batchIds.contains(item.id)) {
        return item.copyWith(
          status: AttachmentUploadStatus.error,
          errorMessage: errorMessage,
        );
      }
      return item;
    }).toList();
  }

  /// 执行完整的附件选取、占位插入、远端上传与结果回填流程
  static Future<void> runPickAndUploadFlow({
    required ChatAttachmentKind kind,
    required FileUploadRepository repository,
    required List<AttachmentItem> Function() getCurrentAttachments,
    required bool Function() isActive,
    required void Function({
      List<AttachmentItem>? pendingAttachments,
      String? errorMessage,
    }) onUpdate,
  }) async {
    final currentList = getCurrentAttachments();
    if (currentList.length >= maxAttachmentCount) {
      onUpdate(errorMessage: '最多只能同时添加 $maxAttachmentCount 个附件');
      return;
    }

    final isImage = kind == ChatAttachmentKind.image;
    final pickLabel = isImage ? '选取图片失败' : '选取文档失败';
    final uploadLabel = isImage ? '图片上传失败' : '文档上传解析失败';

    try {
      final picked = await pickAttachments(
        kind: kind,
        currentCount: currentList.length,
      );
      if (!isActive()) return;

      if (picked.items.isEmpty) {
        if (picked.warningMessage != null) {
          onUpdate(errorMessage: picked.warningMessage);
        }
        return;
      }

      onUpdate(
        pendingAttachments: [...getCurrentAttachments(), ...picked.items],
        errorMessage: picked.warningMessage,
      );

      try {
        final uploadResults = await uploadBatch(
          repository: repository,
          batch: picked.items,
          kind: kind,
        );
        if (!isActive()) return;

        onUpdate(
          pendingAttachments: applyUploadSuccess(
            currentList: getCurrentAttachments(),
            batch: picked.items,
            results: uploadResults,
            kind: kind,
          ),
        );
      } catch (e) {
        if (!isActive()) return;
        final cleanedError = e.toString().replaceAll('Exception: ', '');
        onUpdate(
          pendingAttachments: applyUploadFailure(
            currentList: getCurrentAttachments(),
            batch: picked.items,
            errorMessage: cleanedError,
          ),
          errorMessage: '$uploadLabel: $cleanedError',
        );
      }
    } catch (e) {
      if (!isActive()) return;
      onUpdate(errorMessage: '$pickLabel: $e');
    }
  }
}
