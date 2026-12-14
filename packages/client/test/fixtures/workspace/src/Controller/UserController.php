<?php

namespace App\Controller;

use App\Entity\Admin;
use App\Entity\Order;
use App\Entity\User;
use Symfony\Bridge\Twig\Attribute\Template;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;

class UserController extends AbstractController
{
    public function profile(User $user): Response
    {
        // $this->render('user/commented.html.twig', ['user' => $user]);
        return $this->render('user/profile.html.twig', [
            'user' => $user,
            'title' => 'Profile [of] ' . $user->getFullName(),
        ]);
    }

    public function admin(Admin $admin): Response
    {
        return $this->render('user/profile.html.twig', ['user' => $admin]);
    }

    public function settings(User $user): Response
    {
        return $this->render('user/settings.html.twig', ['user' => $user]);
    }

    #[Template('user/address.html.twig')]
    public function address(User $user): array
    {
        $home = $user->getAddress();

        return ['address' => $home, 'orders' => $user->getOrders(), 'latest' => new Order('A-1')];
    }
}
