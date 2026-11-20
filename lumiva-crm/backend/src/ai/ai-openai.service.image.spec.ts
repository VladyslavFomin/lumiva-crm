import axios from 'axios';
import {
  AiOpenAiService,
  DEFAULT_OPENAI_IMAGE_MODEL,
  resolveOpenAiImageModel,
} from './ai-openai.service';

describe('OpenAI image generation', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses the current image model when the saved setting is the legacy DALL-E 3 value', () => {
    expect(resolveOpenAiImageModel('dall-e-3')).toBe(DEFAULT_OPENAI_IMAGE_MODEL);
    expect(resolveOpenAiImageModel('custom-image-model')).toBe('custom-image-model');
  });

  it('accepts base64 image responses from GPT Image models', async () => {
    const settings = {
      getSettings: jest.fn().mockResolvedValue({
        openAiApiKey: 'test-key',
        openAiBaseUrl: 'https://api.openai.com/v1',
        openAiImageModel: 'dall-e-3',
      }),
    };
    const quota = { assertPlatformAi: jest.fn().mockResolvedValue(undefined) };
    const service = new AiOpenAiService(settings as any, {} as any, {} as any, quota as any);
    const post = jest.spyOn(axios, 'post').mockResolvedValue({
      data: { data: [{ b64_json: 'aW1hZ2U=' }] },
    } as any);

    const result = await service.generateImage({ prompt: 'A test image' }, undefined, 'tenant-1');

    expect(post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/images/generations',
      expect.objectContaining({
        model: DEFAULT_OPENAI_IMAGE_MODEL,
        prompt: 'A test image',
      }),
      expect.any(Object),
    );
    expect(result.url).toBe('data:image/png;base64,aW1hZ2U=');
  });

  it('continues to accept image URLs from compatible providers', async () => {
    const settings = {
      getSettings: jest.fn().mockResolvedValue({
        openAiApiKey: 'test-key',
        openAiImageModel: 'custom-image-model',
      }),
    };
    const quota = { assertPlatformAi: jest.fn().mockResolvedValue(undefined) };
    const service = new AiOpenAiService(settings as any, {} as any, {} as any, quota as any);
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: { data: [{ url: 'https://images.example/image.png' }] },
    } as any);

    await expect(service.generateImage({ prompt: 'A test image' }, undefined, 'tenant-1')).resolves.toEqual({
      url: 'https://images.example/image.png',
      revised_prompt: undefined,
    });
  });
});
