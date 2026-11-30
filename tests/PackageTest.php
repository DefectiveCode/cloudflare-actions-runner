<?php

declare(strict_types=1);

namespace DefectiveCode\Skeleton\Tests;

use Carbon\Carbon;
use ReflectionClass;
use DefectiveCode\Skeleton\Skeleton;
use Illuminate\Support\Facades\Http;
use Illuminate\Foundation\Application;

class PackageTest extends TestCase
{
    public function testItConfiguresPackageAutoloading(): void
    {
        $this->assertSame(realpath(dirname(__DIR__).'/src/Skeleton.php'), new ReflectionClass(Skeleton::class)->getFileName());
        $this->assertSame(realpath(__FILE__), new ReflectionClass(self::class)->getFileName());
    }

    public function testItBootsTestbench(): void
    {
        $this->assertInstanceOf(Application::class, $this->app);
        $this->assertSame('testing', $this->app->environment());
        $this->assertSame('array', config('cache.default'));
        $this->assertSame('array', config('session.driver'));
        $this->assertSame('array', config('mail.default'));
        $this->assertSame('sync', config('queue.default'));
        $this->assertSame('UTC', date_default_timezone_get());
        $this->assertSame('1988-12-15 06:00:00', Carbon::now()->format('Y-m-d H:i:s'));
        $this->assertTrue(Http::preventingStrayRequests());
    }
}
