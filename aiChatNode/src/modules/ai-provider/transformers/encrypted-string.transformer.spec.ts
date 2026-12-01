import {
  EncryptedStringTransformer,
  maskApiKey,
} from './encrypted-string.transformer';

describe('EncryptedStringTransformer', () => {
  const transformer = new EncryptedStringTransformer('unit-test-provider-secret');

  it('加密与解密往返保持明文一致且密文具备随机 IV', () => {
    const plain = 'sk-qiniu-1234567890abcdef';
    const cipherA = transformer.to(plain);
    const cipherB = transformer.to(plain);

    expect(cipherA).toBeTruthy();
    expect(cipherA?.startsWith('enc:v1:')).toBe(true);
    expect(cipherA).not.toBe(cipherB);
    expect(transformer.from(cipherA)).toBe(plain);
    expect(transformer.from(cipherB)).toBe(plain);
  });

  it('已加密串再次调用 to 保持幂等，空串返回 null', () => {
    const cipher = transformer.to('sk-demo-key');
    expect(transformer.to(cipher)).toBe(cipher);
    expect(transformer.to('   ')).toBeNull();
    expect(transformer.to(null)).toBeNull();
  });

  it('密文被篡改或密钥不匹配时显式抛出错误，禁止静默返回空串', () => {
    const cipher = transformer.to('sk-sensitive-secret')!;
    const tampered = `${cipher.slice(0, -2)}ff`;
    const wrongTransformer = new EncryptedStringTransformer('wrong-secret');

    expect(() => transformer.from(tampered)).toThrow('解密失败');
    expect(() => wrongTransformer.from(cipher)).toThrow('解密失败');
  });

  it('maskApiKey 对不同长度密钥安全脱敏', () => {
    expect(maskApiKey(null)).toBeNull();
    expect(maskApiKey('   ')).toBeNull();
    expect(maskApiKey('123456')).toBe('12****56');
    expect(maskApiKey('sk-dc1234567890a33db')).toBe('sk-dc****a33db');
  });
});
